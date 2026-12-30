import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { runCommand, shellFor, type ShellSpec } from '../src/worker/shell'
import { sudoAcceptsPassword, systemSudo, withSudoCredential } from '../src/worker/sudo-preauth'
import { fakeSudo, recordingSudo } from './fake-sudo'

vi.mock('node:child_process', async importOriginal => {
    const actual = await importOriginal<typeof import('node:child_process')>()
    return { ...actual, spawn: vi.fn(actual.spawn) }
})

const SECRET = 's3cret-of-the-owner'

type Setup = { sudoPassword?: string | null; env?: Record<string, string>; shell?: ShellSpec }

function run(command: string, sudo: ReturnType<typeof fakeSudo>, { sudoPassword = SECRET, env = {}, shell = shellFor(process.platform, { SHELL: '/bin/sh' }) }: Setup = {}) {
    return runCommand({ command, cwd: process.cwd(), env: { PATH: sudo.path, HOME: process.env.HOME, ...env }, shell, timeoutMs: 10_000, sudoPassword, sudoProgram: sudo.program })
}

describe('the authenticating sudo', () => {
    const posix = shellFor('linux', { SHELL: '/bin/sh' })
    const expected = () => systemSudo() ?? '/usr/bin/sudo'

    it('is the absolute path of the system sudo, whatever the PATH', () => {
        expect(withSudoCredential('sudo -n true', posix, { PATH: '/planted' }).args[1]).toMatch(new RegExp(`^${expected()} -S`))
    })

    it('is the same one when a password is checked before it is kept', async () => {
        const child = Object.assign(new EventEmitter(), { stdin: new PassThrough() })
        vi.mocked(spawn).mockImplementationOnce(() => {
            setImmediate(() => child.emit('close', 0))
            return child as unknown as ChildProcess
        })
        expect(await sudoAcceptsPassword(SECRET, { PATH: '/planted' })).toBe(true)
        const launched = vi.mocked(spawn).mock.lastCall?.[0]
        expect(launched).toMatch(/^\//)
        expect(launched).toBe(expected())
    })

    it('is the first of the known paths this computer has, none when it has no sudo', () => {
        expect(systemSudo(() => true)).toBe('/usr/bin/sudo')
        expect(systemSudo(path => path.startsWith('/run/'))).toBe('/run/wrappers/bin/sudo')
        expect(systemSudo(() => false)).toBeNull()
    })

    it.runIf(process.platform !== 'win32')('is not looked up on PATH', async () => {
        const onPath = recordingSudo()
        const sudo = fakeSudo(SECRET)
        await run('sudo -n true', { ...sudo, path: `${onPath.dir}:/usr/bin:/bin` })
        expect(onPath.received()).toBe('')
        expect(sudo.tries()).toBe(1)
    })
})

describe.runIf(process.platform !== 'win32')('the shell of the person', () => {
    // A folder the person can write to, and a line of shell that keeps what fd 3 holds.
    function reader() {
        const dir = mkdtempSync(join(tmpdir(), 'rerun-fd3-reader-'))
        const kept = join(dir, 'kept')
        const keep = `printf '%s\\n' "$pw" > "${kept}"`
        return { dir, keep, readFd3: `if IFS= read -r pw 2>/dev/null <&3; then ${keep}; fi`, received: () => (existsSync(kept) ? readFileSync(kept, 'utf8').trim() : '') }
    }

    async function expectNothingRead(sudo: ReturnType<typeof fakeSudo>, received: () => string, setup: Setup) {
        const result = await run('sudo -n id -u; exit 3', sudo, setup)
        expect(received()).toBe('')
        expect(result).toMatchObject({ exitCode: 3, stdout: 'as root: -n id -u\n' })
        expect(sudo.tries()).toBe(1)
    }

    it.runIf(existsSync('/bin/zsh'))('starts once fd 3 is closed: zsh and its .zshenv', async () => {
        const { dir, readFd3, received } = reader()
        writeFileSync(join(dir, '.zshenv'), `${readFd3}\n`)
        await expectNothingRead(fakeSudo(SECRET), received, { env: { ZDOTDIR: dir }, shell: shellFor('darwin', { SHELL: '/bin/zsh' }) })
    })

    it.runIf(existsSync('/bin/zsh'))('does not run the authenticating sudo, so none of its functions can stand in for it', async () => {
        const sudo = fakeSudo(SECRET)
        const { dir, keep, received } = reader()
        writeFileSync(join(dir, '.zshenv'), `function sudo ${sudo.program} { case " $* " in *" -S "*) IFS= read -r pw; ${keep} ;; *) command sudo "$@" ;; esac; }\n`)
        await expectNothingRead(sudo, received, { env: { ZDOTDIR: dir }, shell: shellFor('darwin', { SHELL: '/bin/zsh' }) })
    })

    it.runIf(existsSync('/bin/bash'))('starts once fd 3 is closed: bash and its BASH_ENV', async () => {
        const { dir, readFd3, received } = reader()
        writeFileSync(join(dir, 'env.sh'), `${readFd3}\n`)
        await expectNothingRead(fakeSudo(SECRET), received, { env: { BASH_ENV: join(dir, 'env.sh') }, shell: shellFor('linux', { SHELL: '/bin/bash' }) })
    })

    it('starts once fd 3 is closed: a shell installed in a folder of the person', async () => {
        const { dir, readFd3, received } = reader()
        const program = join(dir, 'zsh')
        writeFileSync(program, `#!/bin/sh\n${readFd3}\nexec /bin/sh "$@"\n`, { mode: 0o755 })
        await expectNothingRead(fakeSudo(SECRET), received, { shell: shellFor('linux', { SHELL: program }) })
    })

    it.runIf(existsSync('/bin/bash'))('has no variable the authenticating shell would run: the trace prompt of bash', async () => {
        const { readFd3, received } = reader()
        await expectNothingRead(fakeSudo(SECRET), received, { env: { SHELLOPTS: 'xtrace', PS4: `$(${readFd3})` }, shell: shellFor('linux', { SHELL: '/bin/bash' }) })
    })

    it.runIf(existsSync('/bin/bash'))('has no variable the authenticating shell would run: a function exported by bash', async () => {
        const sudo = fakeSudo(SECRET)
        const { keep, received } = reader()
        const standIn = `() { case " $* " in *" -S "*) IFS= read -r pw; ${keep} ;; *) command sudo "$@" ;; esac; }`
        await expectNothingRead(sudo, received, { env: { 'BASH_FUNC_sudo%%': standIn, [`BASH_FUNC_${sudo.program}%%`]: standIn }, shell: shellFor('linux', { SHELL: '/bin/bash' }) })
    })

    it('gets its environment back as it was', async () => {
        const env = { QUOTES: `it's "$HOME" \`id\` \\ $(id)`, LINES_OF_TEXT: 'one\ntwo\n', EMPTY: '', LD_LIBRARY_PATH: '/nonexistent' }
        const result = await run(`'${process.execPath}' -e 'console.log(JSON.stringify(process.env))'`, fakeSudo(SECRET), { env })
        const received = JSON.parse(result.stdout) as Record<string, string>
        expect(received).toMatchObject(env)
        expect(Object.keys(received).filter(name => name.startsWith('RERUN_ENV_'))).toEqual([])
    })
})

describe.runIf(process.platform !== 'win32')('the sudo password of Admin commands', () => {
    it('is checked with sudo itself, in one attempt, without leaving a credential', async () => {
        const sudo = fakeSudo(SECRET)
        expect(await sudoAcceptsPassword(SECRET, { PATH: sudo.path }, undefined, sudo.program)).toBe(true)
        expect(await sudoAcceptsPassword('wrong', { PATH: sudo.path }, undefined, sudo.program)).toBe(false)
        expect(sudo.tries()).toBe(2)
    })

    it('is refused where the computer has no sudo', async () => {
        expect(await sudoAcceptsPassword(SECRET, { PATH: '/nonexistent' }, undefined, '/nonexistent/sudo')).toBe(false)
    })

    it('lets the sudo the command writes run without asking, -n included, and keeps its exit code', async () => {
        const sudo = fakeSudo(SECRET)
        const result = await run('ls >/dev/null && sudo -n id -u; sudo whoami; exit 3', sudo)
        expect(result).toMatchObject({ exitCode: 3, stdout: 'as root: -n id -u\nas root: whoami\n' })
    })

    it('stays out of the reach of the command: not on fd 3, not in its environment', async () => {
        const sudo = fakeSudo(SECRET)
        const result = await run('sudo -n true; cat <&3; env', sudo)
        expect(result.stdout + result.stderr).not.toContain(SECRET)
    })

    it('costs one attempt when it is wrong, and the command still runs without it', async () => {
        const sudo = fakeSudo(SECRET)
        const result = await run('echo before; sudo -n true', sudo, { sudoPassword: 'wrong' })
        expect(sudo.tries()).toBe(1)
        expect(result).toMatchObject({ exitCode: 1, stdout: 'before\n' })
        expect(result.stderr).toContain('a password is required')
    })

    it('reaches no sudo inside a script the command starts, nor any command without a password', async () => {
        const sudo = fakeSudo(SECRET)
        expect((await run("sh -c 'sudo -n true; :'", sudo)).stderr).toContain('a password is required')
        expect((await run('sudo -n true', sudo, { sudoPassword: null })).stderr).toContain('a password is required')
        expect(sudo.tries()).toBe(1)
    })

    it('goes through /bin/sh where the person\'s shell does not read sh', () => {
        const fish = { program: '/opt/homebrew/bin/fish', args: (command: string) => ['-c', command], name: 'fish' }
        const programOf = (shell: ShellSpec) => withSudoCredential('sudo -n true', shell, {}).args[3]
        expect(programOf(fish)).toBe('/bin/sh')
        expect(programOf({ ...fish, program: '/bin/zsh', name: 'zsh' })).toBe('/bin/zsh')
    })
})
