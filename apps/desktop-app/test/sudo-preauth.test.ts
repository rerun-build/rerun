import { describe, expect, it } from 'vitest'
import { runCommand, shellFor } from '../src/worker/shell'
import { sudoAcceptsPassword, withSudoCredential } from '../src/worker/sudo-preauth'
import { fakeSudo } from './fake-sudo'

const SECRET = 's3cret-of-the-owner'

function run(command: string, sudo: ReturnType<typeof fakeSudo>, sudoPassword: string | null = SECRET) {
    const env = { PATH: sudo.path, HOME: process.env.HOME }
    return runCommand({ command, cwd: process.cwd(), env, shell: shellFor(process.platform, { SHELL: '/bin/sh' }), timeoutMs: 10_000, sudoPassword })
}

describe.runIf(process.platform !== 'win32')('the sudo password of Admin commands', () => {
    it('is checked with sudo itself, in one attempt, without leaving a credential', async () => {
        const sudo = fakeSudo(SECRET)
        expect(await sudoAcceptsPassword(SECRET, { PATH: sudo.path })).toBe(true)
        expect(await sudoAcceptsPassword('wrong', { PATH: sudo.path })).toBe(false)
        expect(sudo.tries()).toBe(2)
    })

    it('is refused where the computer has no sudo', async () => {
        expect(await sudoAcceptsPassword(SECRET, { PATH: '/nonexistent' })).toBe(false)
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
        const result = await run('echo before; sudo -n true', sudo, 'wrong')
        expect(sudo.tries()).toBe(1)
        expect(result).toMatchObject({ exitCode: 1, stdout: 'before\n' })
        expect(result.stderr).toContain('a password is required')
    })

    it('reaches no sudo inside a script the command starts, nor any command without a password', async () => {
        const sudo = fakeSudo(SECRET)
        expect((await run("sh -c 'sudo -n true; :'", sudo)).stderr).toContain('a password is required')
        expect((await run('sudo -n true', sudo, null)).stderr).toContain('a password is required')
        expect(sudo.tries()).toBe(1)
    })

    it('goes through /bin/sh where the person\'s shell does not read sh', () => {
        const fish = { program: '/opt/homebrew/bin/fish', args: (command: string) => ['-c', command], name: 'fish' }
        expect(withSudoCredential('sudo -n true', fish).shell.program).toBe('/bin/sh')
        expect(withSudoCredential('sudo -n true', { ...fish, program: '/bin/zsh', name: 'zsh' }).shell.program).toBe('/bin/zsh')
    })
})
