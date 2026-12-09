import { asksForSudo, type RemoteComputerView } from '@rerun/contracts'

// What a coworker never runs on a person's computer, whatever the card says: raising its own
// privileges, and the few commands that wipe a disk or stop the machine. A yes on a card cannot lift
// these; the person runs them themselves if they mean it. The one exception is sudo on a computer whose
// owner switched on Admin commands in the desktop app (the `admin` capability): it then goes to the
// card like any command that hides what it runs.

const ELEVATION: RegExp[] = [/(?:^|[\s;&|(`$])doas\b/i, /(?:^|[\s;&|(`$])pkexec\b/i, /(?:^|[\s;&|(`$])su(?:\s+-|\s+root\b|\s*$)/i, /\brunas(?:\.exe)?\s/i, /-verb\s+["']?runas\b/i, /\bgsudo\b/i]

// Where a command starts: the beginning, after a separator, or behind a program that only passes it
// on. `grep -r shutdown src` names the word, it does not run it.
const AT_COMMAND = String.raw`(?:^|[;&|(\n\`]|\$\()\s*(?:(?:nohup|exec|command|time|nice|env)\s+)*`

const DESTRUCTIVE: RegExp[] = [
    /\brm\s+(?:-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*)\s+(?:\/|~\/?|\$HOME\/?)(?:\s|$|\*)/i,
    /\bmkfs(?:\.\w+)?\b/i,
    new RegExp(`${AT_COMMAND}(?:shutdown|halt|poweroff|reboot|kexec)\\b`, 'i'),
    // The program sudo starts, past its options and a relay, by its name or its path: `sudo -u root /sbin/reboot`,
    // not `sudo last reboot`.
    /(?:^|[\s;&|(`$])sudo(?:\s+(?:-[ugCDhprtTU]\s+\S+|-\S+))*\s+(?:(?:nohup|exec|command|time|nice|env)\s+)*(?:\S*\/)?(?:shutdown|halt|poweroff|reboot|kexec)(?:\s|$)/i,
    /\bsystemctl\s+(?:poweroff|reboot|halt|kexec)\b/i,
    /\b(?:tel)?init\s+[06]\b/,
    /sysrq-trigger/,
    /\bdd\s+[^|;&]*of=\/dev\//i,
    /:\(\)\s*\{/,
    /\bchown\s+-R\s+\S+\s+\/(?:\s|$)/,
    /\bdiskutil\s+(?:erase|zero|secureErase|partitionDisk)/i,
    /\bformat(?:\.com)?\s+[a-z]:/i,
    /\bformat-volume\b/i,
    /\bclear-disk\b/i,
    /\bdiskpart\b/i,
    /\bbcdedit\b/i,
    /\bremove-item\b[^|;]*-recurse[^|;]*\s["']?[a-z]:\\?["']?(?:\s|$)/i,
    /\breg(?:\.exe)?\s+delete\s+hklm\b/i,
    /\bstop-computer\b|\brestart-computer\b/i,
    /\bcipher\s+\/w\b/i,
    /\bvssadmin\s+delete\b/i,
]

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
    if (ELEVATION.some(pattern => pattern.test(command))) return 'it asks for administrator rights (runas, UAC, su, doas), which a coworker never takes on a computer'
    const sudo = asksForSudo(command) ? sudoRefusal(view) : null
    if (sudo) return sudo
    if (DESTRUCTIVE.some(pattern => pattern.test(command))) return 'it can wipe a disk or stop the computer'
    return null
}
