import { spawn, type ChildProcess } from 'node:child_process'
import type { Writable } from 'node:stream'
import type { ShellSpec } from './shell'

// How a command that runs sudo gets the password the owner kept in this computer's keychain, without
// the command being able to read it. Before the command, in the same shell, `sudo -S -v` reads it from a
// descriptor of its own (fd 3), closed before the command starts; nothing is written to disk. Without a
// terminal sudo keeps the credential per parent process (`timestamp_type` in sudoers(5)), so the sudo the
// command writes itself runs without asking, `sudo -n` included, while a sudo inside a script the
// command starts has another parent and gets nothing.

const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'yash'])
const POSIX_SH: ShellSpec = { program: '/bin/sh', args: command => ['-c', command], name: 'sh' }

// The group followed by `exit $?` keeps the shell from replacing itself with the command's last sudo,
// which would give that sudo another parent. A wrong password costs one attempt: sudo finds the end of
// fd 3 when it asks again.
export function withSudoCredential(command: string, shell: ShellSpec): { shell: ShellSpec; command: string } {
    return { shell: POSIX_SHELLS.has(shell.name) ? shell : POSIX_SH, command: `sudo -S -p '' -v <&3 3<&-; exec 3<&-\n{\n${command}\n}\nexit $?` }
}

export type ShellLaunch = { cwd: string; env: NodeJS.ProcessEnv; detached: boolean; sudoPassword?: string | null }

export function spawnInShell(shell: ShellSpec, command: string, { cwd, env, detached, sudoPassword }: ShellLaunch): ChildProcess {
    const launch = sudoPassword ? withSudoCredential(command, shell) : { shell, command }
    const child = spawn(launch.shell.program, launch.shell.args(launch.command), { cwd, env, detached, windowsHide: true, stdio: sudoPassword ? ['ignore', 'pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'] })
    const passwordPipe = child.stdio[3] as Writable | null | undefined
    if (sudoPassword && passwordPipe) {
        passwordPipe.on('error', () => {})
        passwordPipe.end(`${sudoPassword}\n`)
    }
    return child
}

// Whether sudo takes this password, in one attempt, leaving no cached credential behind (`-k`).
export function sudoAcceptsPassword(password: string, env: NodeJS.ProcessEnv = process.env, timeoutMs = 20_000): Promise<boolean> {
    return new Promise(resolve => {
        const child = spawn('sudo', ['-k', '-S', '-p', '', '-v'], { env, stdio: ['pipe', 'ignore', 'ignore'], timeout: timeoutMs })
        child.once('error', () => resolve(false))
        child.once('close', code => resolve(code === 0))
        child.stdin.on('error', () => {})
        child.stdin.end(`${password}\n`)
    })
}
