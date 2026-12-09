import type { RemoteFacts } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { refusedCommand as refusedOn } from './command-policy.js'

const plain = { capabilities: ['shell' as const], online: true, facts: null, protocol: 3 }
const lendsAdmin = { ...plain, capabilities: ['shell' as const, 'admin' as const] }
const refusedCommand = (command: string) => refusedOn(command, plain)
const windows = { os: 'win' } as unknown as RemoteFacts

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
})
