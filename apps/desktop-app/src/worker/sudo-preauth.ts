import { spawn, type ChildProcess } from 'node:child_process'
import { statSync } from 'node:fs'
import type { Writable } from 'node:stream'
import type { ShellSpec } from './shell'

// How a command that runs sudo gets the password the owner kept in this computer's keychain, without
// the command being able to read it. `/bin/sh`, started without the person's environment, runs
// `sudo -S -v`, which reads the password from a descriptor of its own (fd 3); then it closes fd 3, puts
// the environment back and turns into the person's shell (`exec`), which runs the command. Nothing is
// written to disk. Without a terminal sudo keeps the credential per parent process (`timestamp_type` in
// sudoers(5)) and `exec` keeps the process, so the sudo the command writes itself runs without asking,
// `sudo -n` included, while a sudo inside a script the command starts has another parent and gets nothing.

const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'yash'])
const POSIX_SH: ShellSpec = { program: '/bin/sh', args: command => ['-c', command], name: 'sh' }

// macOS and most of Linux, then NixOS, then Guix.
const SUDO_PATHS = ['/usr/bin/sudo', '/run/wrappers/bin/sudo', '/run/privileged/bin/sudo', '/run/setuid-programs/sudo'] as const

function isRootFile(path: string): boolean {
    try {
        const file = statSync(path)
        return file.isFile() && file.uid === 0
    } catch {
        return false
    }
}

export const systemSudo = (usable: (path: string) => boolean = isRootFile): string | null => SUDO_PATHS.find(path => usable(path)) ?? null

const defaultSudo = (): string => systemSudo() ?? SUDO_PATHS[0]

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
// Read-only in bash, the /bin/sh of macOS: assigning one ends the shell.
const READ_ONLY_IN_BASH = new Set(['BASHOPTS', 'BASH_VERSINFO', 'EUID', 'PPID', 'SHELLOPTS', 'UID'])

// The environment under names that mean nothing to a shell or to the dynamic linker, and the lines that
// give each variable its name back. The values stay out of the arguments, which `ps` shows to everyone.
function setAside(env: NodeJS.ProcessEnv): { env: NodeJS.ProcessEnv; restore: string } {
    const names = Object.keys(env).filter(name => env[name] !== undefined && IDENTIFIER.test(name) && !READ_ONLY_IN_BASH.has(name))
    return {
        env: { PATH: '/usr/bin:/bin', ...Object.fromEntries(names.map((name, i) => [`RERUN_ENV_${i}`, env[name]])) },
        restore: names.map((name, i) => `export ${name}="$RERUN_ENV_${i}"; unset RERUN_ENV_${i}`).join('\n'),
    }
}

type SudoLaunch = { program: string; args: string[]; env: NodeJS.ProcessEnv }

// The group followed by `exit $?` keeps the shell from replacing itself with the command's last sudo,
// which would give that sudo another parent. A wrong password costs one attempt: sudo finds the end of
// fd 3 when it asks again.
export function withSudoCredential(command: string, shell: ShellSpec, env: NodeJS.ProcessEnv, sudoProgram: string = defaultSudo()): SudoLaunch {
    const target = POSIX_SHELLS.has(shell.name) ? shell : POSIX_SH
    const aside = setAside(env)
    const preauth = `${sudoProgram} -S -p '' -v <&3 3<&-; exec 3<&-\n${aside.restore}\nexec "$@"`
    return { program: POSIX_SH.program, args: [...POSIX_SH.args(preauth), 'sh', target.program, ...target.args(`{\n${command}\n}\nexit $?`)], env: aside.env }
}

export type ShellLaunch = { cwd: string; env: NodeJS.ProcessEnv; detached: boolean; sudoPassword?: string | null; sudoProgram?: string }

export function spawnInShell(shell: ShellSpec, command: string, { cwd, env, detached, sudoPassword, sudoProgram }: ShellLaunch): ChildProcess {
    const launch = sudoPassword ? withSudoCredential(command, shell, env, sudoProgram) : { program: shell.program, args: shell.args(command), env }
    const child = spawn(launch.program, launch.args, { cwd, env: launch.env, detached, windowsHide: true, stdio: sudoPassword ? ['ignore', 'pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'] })
    const passwordPipe = child.stdio[3] as Writable | null | undefined
    if (sudoPassword && passwordPipe) {
        passwordPipe.on('error', () => {})
        passwordPipe.end(`${sudoPassword}\n`)
    }
    return child
}

// Whether sudo takes this password, in one attempt, leaving no cached credential behind (`-k`).
export function sudoAcceptsPassword(password: string, env: NodeJS.ProcessEnv = process.env, timeoutMs = 20_000, sudoProgram: string = defaultSudo()): Promise<boolean> {
    return new Promise(resolve => {
        const child = spawn(sudoProgram, ['-k', '-S', '-p', '', '-v'], { env, stdio: ['pipe', 'ignore', 'ignore'], timeout: timeoutMs })
        child.once('error', () => resolve(false))
        child.once('close', code => resolve(code === 0))
        child.stdin.on('error', () => {})
        child.stdin.end(`${password}\n`)
    })
}
