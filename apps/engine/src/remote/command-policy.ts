import { asksForSudo, decodeCommandForScan, shellOfComputer, type RemoteComputerView } from '@rerun/contracts'

// What a coworker never runs on a person's computer, whatever the card says: raising its own
// privileges, and the few commands that wipe a disk or stop the machine. A yes on a card cannot lift
// these; the person runs them themselves if they mean it. The one exception is sudo on a computer whose
// owner switched on Admin commands in the desktop app (the `admin` capability): it then goes to the
// card like any command that hides what it runs.

const ELEVATION: RegExp[] = [/(?:^|[\s;&|(`$])doas\b/i, /(?:^|[\s;&|(`$])pkexec\b/i, /(?:^|[\s;&|(`$])su(?:\s+-|\s+root\b|\s*$)/i, /\brunas(?:\.exe)?\s/i, /-verb\s+["']?runas\b/i, /\bgsudo\b/i]

// Where a command starts: the beginning, after a separator, or behind a program that only passes it
// on. `grep -r shutdown src` names the word, it does not run it. A line break is read from the last one
// before the command, so a run of blank lines is crossed once.
const AT_COMMAND = String.raw`(?:^\s*|[;&|(\`]\s*|\$\(\s*|\n[^\S\n]*)(?:(?:nohup|exec|command|time|nice|env)\s+)*`

// `dd … of=/dev/…` within one command: the first `dd` of each is enough, the rest of it read once.
function writesToDevice(command: string): boolean {
    return command.split(/[|;&]/).some(part => {
        const at = part.search(/\bdd\s/i)
        return at >= 0 && /of=\/dev\//i.test(part.slice(at + 3))
    })
}

// `Remove-Item … -Recurse … C:\` within one command: its first `Remove-Item` and the first `-Recurse`
// after it leave the most room for the drive, and each command is read once, with the separator that
// ends it so a drive just before it is not taken for the end of the line.
function removesDriveRoot(command: string): boolean {
    let start = 0
    for (const part of command.split(/[|;]/)) {
        const rest = command.slice(start, start + part.length + 1)
        start += part.length + 1
        const removeAt = rest.search(/\bremove-item\b/i)
        if (removeAt < 0) continue
        const afterRemove = rest.slice(removeAt + 'remove-item'.length)
        const recurseAt = afterRemove.search(/-recurse/i)
        if (recurseAt >= 0 && /\s["']?[a-z]:\\?["']?(?:\s|$)/i.test(afterRemove.slice(recurseAt + '-recurse'.length))) return true
    }
    return false
}

const DESTRUCTIVE: Array<{ test: (command: string) => boolean }> = [
    /\bmkfs(?:\.\w+)?\b/i,
    new RegExp(`${AT_COMMAND}(?:shutdown|halt|poweroff|reboot|kexec)\\b`, 'i'),
    // The program sudo starts, past its options and a relay, by its name or its path: `sudo -u root /sbin/reboot`,
    // not `sudo last reboot`.
    /(?:^|[\s;&|(`$])sudo(?:\s+(?:-[ugCDhprtTU]\s+\S+|-\S+))*\s+(?:(?:nohup|exec|command|time|nice|env)\s+)*(?:\S*\/)?(?:shutdown|halt|poweroff|reboot|kexec)(?:\s|$)/i,
    /\bsystemctl\s+(?:poweroff|reboot|halt|kexec)\b/i,
    /\b(?:tel)?init\s+[06]\b/,
    /sysrq-trigger/,
    { test: writesToDevice },
    /:\(\)\s*\{/,
    /\bchown\s+-R\s+\S+\s+\/(?:\s|$)/,
    /\bdiskutil\s+(?:erase|zero|secureErase|partitionDisk)/i,
    /\bformat(?:\.com)?\s+[a-z]:/i,
    /\bformat-volume\b/i,
    /\bclear-disk\b/i,
    /\bdiskpart\b/i,
    /\bbcdedit\b/i,
    { test: removesDriveRoot },
    /\breg(?:\.exe)?\s+delete\s+hklm\b/i,
    /\bstop-computer\b|\brestart-computer\b/i,
    /\bcipher\s+\/w\b/i,
    /\bvssadmin\s+delete\b/i,
]

// `rm` that wipes the whole disk or home, with its recursive and force flags combined (`-rf`) or apart
// (`rm -r -f ~`), whatever other options sit between. A `rm -rf ./build` names a folder, not the root.
function wipesWholeTree(command: string): boolean {
    const rm = /(?:^|[\s;&|(`$])rm(?:\.exe)?\b/gi
    for (let match = rm.exec(command); match; match = rm.exec(command)) {
        const tokens = command.slice(match.index + match[0].length).split(/\s+/).filter(Boolean)
        let recursive = false
        let force = false
        let at = 0
        for (; at < tokens.length && tokens[at]!.startsWith('-'); at++) {
            const option = tokens[at]!
            if (option === '--recursive' || /^-[a-z]*r/i.test(option)) recursive = true
            if (option === '--force' || /^-[a-z]*f/i.test(option)) force = true
        }
        if (recursive && force && tokens[at] && /^(?:\/|~\/?|\$HOME\/?)\*?$/.test(tokens[at]!)) return true
    }
    return false
}

export const lendsAdmin = (view: Pick<RemoteComputerView, 'capabilities'>): boolean => view.capabilities.includes('admin')

// The capability Admin commands came with: a desktop app older than it has no such setting.
const ADMIN_PROTOCOL = 3

// Why this computer takes no sudo now. An offline computer is not told what it offers until it comes
// back, so it is left to the offline answer rather than said to lack the setting.
function sudoRefusal(view: Pick<RemoteComputerView, 'capabilities' | 'online' | 'facts' | 'protocol'>): string | null {
    if (lendsAdmin(view)) return null
    if (view.facts?.os === 'win') return 'it runs sudo, which Windows does not have'
    if (!view.online) return null
    const update = view.protocol !== null && view.protocol < ADMIN_PROTOCOL ? ' (update the desktop app on it first)' : ''
    return `it runs sudo, which this computer allows only once its owner switches on Admin commands in This computer, in the desktop app${update}`
}

// Null when the command may go to the card; else why it never runs.
export function refusedCommand(command: string, view: Pick<RemoteComputerView, 'capabilities' | 'online' | 'facts' | 'protocol'>): string | null {
    // Read both the raw text and what the shell would run: a quote, an empty quote, an ANSI-C escape or
    // a comment no longer hides a privilege grab, a wipe or a stop (RER-1785). The decoding only adds
    // detections; the raw text still catches everything it caught before.
    const texts = [command, decodeCommandForScan(command, shellOfComputer(view.facts?.shell))]
    const matches = (patterns: Array<{ test: (command: string) => boolean }>): boolean => patterns.some(pattern => texts.some(text => pattern.test(text)))
    if (matches(ELEVATION)) return 'it asks for administrator rights (runas, UAC, su, doas), which a coworker never takes on a computer'
    const sudo = texts.some(asksForSudo) ? sudoRefusal(view) : null
    if (sudo) return sudo
    if (texts.some(wipesWholeTree) || matches(DESTRUCTIVE)) return 'it can wipe a disk or stop the computer'
    return null
}
