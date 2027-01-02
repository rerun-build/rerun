import type { RemoteFacts } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { samplesOf } from '../../../../packages/contracts/test/samples.js'
import { LINEAR_BUDGET_MS, elapsedWarmMs } from '../../../../packages/contracts/test/time-budget.js'
import { refusedCommand as refusedOn, waitsForAdmin } from './command-policy.js'

const plain = { capabilities: ['shell' as const], online: true, facts: null, protocol: 3 }
const lendsAdmin = { ...plain, capabilities: ['shell' as const, 'admin' as const] }
const refusedCommand = (command: string) => refusedOn(command, plain)
const windows = { os: 'win' } as unknown as RemoteFacts
const mac = { os: 'mac', adminSupported: true } as unknown as RemoteFacts

describe('refusedCommand', () => {
    it.each([
        'cd ~ ; doas reboot',
        'pkexec bash',
        'su -',
        'su root -c ls',
        'runas /user:Administrator cmd',
        'Start-Process powershell -Verb RunAs',
        "Start-Process cmd -Verb 'runas'",
        'gsudo choco install ffmpeg',
    ])('never raises privileges: %s', command => {
        expect(refusedCommand(command)).toMatch(/administrator/)
        expect(refusedOn(command, lendsAdmin)).toMatch(/administrator/)
    })

    it.each(['sudo rm -rf /var/cache', 'echo x && sudo apt install ffmpeg', 'ls; sudo -n true'])('runs sudo only where the owner switched on Admin commands, and says where: %s', command => {
        expect(refusedCommand(command)).toBe('it runs sudo, which this computer allows only once its owner switches on Admin commands in This computer, in the desktop app')
        expect(refusedOn(command, lendsAdmin)).toBeNull()
    })

    it('leaves an offline computer to the offline answer, and says what Windows and an older app lack', () => {
        expect(refusedOn('sudo apt update', { ...plain, online: false })).toBeNull()
        expect(refusedOn('sudo apt update', { ...plain, online: false, facts: windows })).toBe('it runs sudo, which Windows does not have')
        expect(refusedOn('sudo apt update', { ...plain, protocol: 2 })).toMatch(/Admin commands in This computer, in the desktop app \(update the desktop app on it first\)$/)
    })

    it.each(['sudo mkfs.ext4 /dev/sda1', 'sudo shutdown -h now', 'apt update && sudo -n reboot', 'sudo /sbin/reboot', 'sudo -u root /sbin/shutdown -h now', 'sudo -- reboot', 'sudo env poweroff'])('still refuses what wipes a disk or stops the computer behind sudo: %s', command => {
        expect(refusedOn(command, lendsAdmin)).toMatch(/wipe a disk/)
    })

    it.each(['sudo systemctl restart nginx', 'sudo last reboot', 'sudo grep shutdown /var/log/syslog', 'sudo journalctl --grep reboot', 'sudo apt install kexec-tools'])('lets sudo read about a reboot: %s', command => {
        expect(refusedOn(command, lendsAdmin)).toBeNull()
    })

    it.each(['rm -rf /', 'rm -rf ~', 'rm -fr $HOME/', 'rm -rf / --no-preserve-root', 'mkfs.ext4 /dev/sda1', 'dd if=/dev/zero of=/dev/disk2', 'shutdown -h now', 'make build && reboot', 'nohup shutdown -r now', 'systemctl poweroff', '(halt)', 'diskutil eraseDisk APFS X disk2', 'format C: /q', 'Format-Volume -DriveLetter D', 'diskpart', 'Remove-Item -Recurse -Force C:\\', 'reg delete HKLM\\Software\\X', 'Stop-Computer', ':(){ :|:& };:'])(
        'never wipes a disk nor stops the computer: %s',
        command => {
            expect(refusedCommand(command)).toMatch(/wipe a disk/)
        },
    )

    it.each(['ffmpeg -i rush.mov out.mp4', 'rm -rf ./build', 'rm -rf ~/Rerun/tmp', 'echo sudoku', 'grep -r shutdown src', 'git commit -m "fix reboot loop"', 'cat halt.log', 'ls reboot-notes', 'python3 train.py --epochs 3', 'Get-ChildItem C:\\Users', 'git status', 'ls "Vidéos été 2026"', 'Remove-Item -Recurse .\\cache'])('lets an ordinary command go to the card: %s', command => {
        expect(refusedCommand(command)).toBeNull()
    })

    // The list is read on what the shell would run, not on the raw text: quotes, empty quotes, ANSI-C
    // escapes and comments no longer hide a wipe, a stop or a privilege grab (RER-1785).
    it.each(['rm -rf "$HOME"', 'rm -r -f ~', 'rm -f -r /', 'rm -r -f /', "$'\\x73hutdown' -h now", 'rm -rf "$HOME"/'])('still refuses a disguised wipe or stop: %s', command => {
        expect(refusedCommand(command)).toMatch(/wipe a disk/)
    })

    it.each(["d''oas reboot", 'cd ~ ; pk""exec bash'])('still sees a disguised privilege grab: %s', command => {
        expect(refusedCommand(command)).toMatch(/administrator/)
    })

    it.each(['rm -rf ~/"Old Projects"', 'rm -rf /"Volumes/My Disk"', 'rm -rf "$HOME"/"My Folder"', "rm -rf ~/'Vidéos été 2026'"])('lets the wipe of a named folder go to the card, its name in quotes: %s', command => {
        expect(refusedCommand(command)).toBeNull()
    })

    it.each(["ls x\u00a0# ; s''udo apt update", "ls <<EOF\nx\nEOF\n$'\\x73hutdown' -h now", "echo $$'x' ; s''udo apt update"])('still refuses past a comment that is none, a heredoc or a process id: %j', command => {
        expect(refusedCommand(command)).not.toBeNull()
    })

    it('still sees a disguised sudo, held back until Admin commands is on', () => {
        expect(refusedCommand("s''udo apt update")).toMatch(/Admin commands/)
        expect(refusedOn("s''udo apt update", lendsAdmin)).toBeNull()
    })
})

describe('refusedCommand on any command', () => {
    // The three patterns as they were written before, kept to check the reading did not move.
    const atCommandBefore = String.raw`(?:^|[;&|(\n\`]|\$\()\s*(?:(?:nohup|exec|command|time|nice|env)\s+)*`
    const wipesBefore = [
        /\brm\s+(?:-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*)\s+(?:\/|~\/?|\$HOME\/?)(?:\s|$|\*)/i,
        new RegExp(`${atCommandBefore}(?:shutdown|halt|poweroff|reboot|kexec)\\b`, 'i'),
        /\bdd\s+[^|;&]*of=\/dev\//i,
    ]

    it.each(['ls\n\n  shutdown now', 'x;\n nohup\treboot', 'rm -Rf /', 'rm -xfR ~/', 'dd  bs=1M OF=/DEV/sda', 'dd if=x | tee of=/dev/sda', 'dd\nof=/dev/sda'])('refuses as before: %j', command => {
        expect(refusedCommand(command) !== null).toBe(wipesBefore.some(pattern => pattern.test(command)))
    })

    it('refuses every short command made of these words as before', () => {
        const parts = ['\n', ' ', ';', '|', '(', '$(', 'nohup ', 'shutdown', 'x', 'rm ', '-', 'r', 'f', '/', '~', 'dd ', 'of=/dev/', 'OF=/DEV/']
        for (const a of parts) for (const b of parts) for (const c of parts) for (const d of parts) {
            const command = `${a}${b}${c}${d}`
            expect(refusedCommand(command) !== null, JSON.stringify(command)).toBe(wipesBefore.some(pattern => pattern.test(command)))
        }
    })

    it('reads a long command in one pass', () => {
        for (const command of [`${'\n'.repeat(100_000)}x`, `rm -${'r'.repeat(100_000)}x`, `${'dd '.repeat(33_000)}x`, `dd${' '.repeat(100_000)}x`]) {
            const started = performance.now()
            refusedCommand(command)
            expect(performance.now() - started).toBeLessThan(250)
        }
    })
})

describe('refusedCommand on Remove-Item', () => {
    it('refuses what the pattern refused, and only that', () => {
        const pattern = /\bremove-item\b[^|;]*-recurse[^|;]*\s["']?[a-z]:\\?["']?(?:\s|$)/i
        const alphabet = ['remove-item', 'Remove-Item', '-recurse', '-Recurse', ' ', '\t', 'c:', 'C:\\', '"', "'", '|', ';', 'a', '_']
        for (const command of samplesOf(alphabet, 20_000, 10)) expect(refusedCommand(command) !== null, command).toBe(pattern.test(command))
    })

    it('reads a long command once', () => {
        for (const command of [`${'remove-item -recurse '.repeat(5_000)}x`, `${'Remove-Item a'.repeat(8_000)}`, `${'remove-item -recurse a;'.repeat(5_000)}`]) {
            expect(elapsedWarmMs(() => refusedCommand(command), () => refusedCommand('Remove-Item -Recurse .\\cache'))).toBeLessThan(LINEAR_BUDGET_MS)
        }
    })
})

describe('waitsForAdmin', () => {
    const steered = { ...plain, protocol: 6, facts: mac }

    it('holds for a command that only Admin commands keep back, where their owner can turn them on from elsewhere', () => {
        expect(waitsForAdmin('sudo softwareupdate -ia', steered)).toBe(true)
        expect(waitsForAdmin('s"udo" softwareupdate -ia', steered)).toBe(true)
        expect(waitsForAdmin('softwareupdate -l', steered)).toBe(false)
    })

    it('leaves the rest to the refusal: an older app, Windows, offline, and what no yes can lift', () => {
        expect(waitsForAdmin('sudo ls', { ...steered, protocol: 5 })).toBe(false)
        expect(waitsForAdmin('sudo ls', { ...steered, facts: windows })).toBe(false)
        expect(waitsForAdmin('sudo ls', { ...steered, online: false })).toBe(false)
        expect(waitsForAdmin('sudo ls', { ...steered, capabilities: ['shell', 'admin'] })).toBe(false)
        for (const command of ['sudo reboot', 'sudo su -', 'sudo mkfs.ext4 /dev/sda1']) expect(waitsForAdmin(command, steered)).toBe(false)
    })

    it('leaves to the refusal a computer that cannot lend sudo, and sends no one to a setting it lacks', () => {
        for (const facts of [{ ...mac, adminSupported: false }, { ...mac, adminSupported: undefined }, null]) expect(waitsForAdmin('sudo ls', { ...steered, facts })).toBe(false)
        expect(refusedOn('sudo ls', { ...steered, facts: { ...mac, adminSupported: false } })).toBe('it runs sudo, which this computer cannot lend: it has no sudo, or no keychain to keep its password in')
    })

    it('names both places where a command that never gets a card is refused', () => {
        expect(refusedOn('sudo ls', steered)).toContain('in This computer, in the desktop app, or in Computers from another device')
    })
})
