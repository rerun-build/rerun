import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { launchArguments, leftScopeOf, lookDelay, parseScriptUnits, scriptFileText, scriptUnitsAvailable, type ScriptLaunch } from './script-units.js'

const folder = mkdtempSync(join(tmpdir(), 'rerun-script-units-'))
const launch = (over: Partial<ScriptLaunch>): ScriptLaunch => ({ runId: 'run1', command: 'true', cwd: folder, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' }, timeoutSec: 60, ...over })

function fileOf(over: Partial<ScriptLaunch>): string {
    const path = join(folder, `${Math.random().toString(36).slice(2)}.sh`)
    writeFileSync(path, scriptFileText(launch(over), '/bin/bash'))
    return path
}

describe('the file a script unit runs', () => {
    it('gives the command its folder and its variables as they are, whatever they hold', async () => {
        const secret = `a'b "c" $HOME \`id\`\n\\ end`
        const { stdout } = await promisify(execFile)('/bin/bash', [fileOf({ command: 'printf "%s|%s" "$SECRET" "$PWD"', env: { PATH: '/usr/bin:/bin', SECRET: secret, 'not-a-name': 'x' } })])
        const [value, cwd] = stdout.split('|')
        expect(value).toBe(secret)
        expect(cwd!.endsWith(folder.split('/').at(-1)!)).toBe(true)
    })

    it.each([60, 0])('ends with the exit code of the command (limit %i)', async timeoutSec => {
        await expect(promisify(execFile)('/bin/bash', [fileOf({ command: 'exit 7', timeoutSec })])).rejects.toMatchObject({ code: 7 })
        await expect(promisify(execFile)('/bin/bash', [fileOf({ command: 'exit 0', timeoutSec })])).resolves.toBeTruthy()
    })

    // systemd reads a SIGTERM as a clean end, and would leave a script with no limit stopped.
    it('turns a SIGTERM into a failure when it has no limit, whoever receives it', async () => {
        const child = spawn('/bin/bash', [fileOf({ command: 'echo up; exec sleep 20', timeoutSec: 0 })], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
        await new Promise(resolve => child.stdout.once('data', resolve))
        const ended = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
        process.kill(child.pid!, 'SIGTERM')
        expect(await ended).toEqual({ code: 143, signal: null })
        process.kill(-child.pid!, 'SIGKILL')
    })
})

describe('the unit of a script', () => {
    const owner = { uid: 1000, gid: 1000 }

    it('is stopped at its limit, and never started again', () => {
        const args = launchArguments(launch({ timeoutSec: 21_600 }), owner, '/bin/bash')
        expect(args).toContain('--property=RuntimeMaxSec=21600')
        expect(args.join(' ')).not.toContain('Restart=')
        expect(args.slice(-2)).toEqual(['/bin/bash', '/run/rerun-scripts/run1.sh'])
    })

    it('has no limit and starts again after a failure, up to 20 times in an hour, however slowly it crashes', () => {
        const args = launchArguments(launch({ timeoutSec: 0 }), owner, '/bin/bash')
        expect(args).toEqual(expect.arrayContaining(['--property=Restart=on-failure', '--property=RestartSec=1', '--property=StartLimitIntervalSec=3600', '--property=StartLimitBurst=20']))
        expect(args.join(' ')).not.toContain('RuntimeMaxSec')
    })

    it('carries neither the command nor its variables, which `systemctl show` would print', () => {
        expect(launchArguments({ ...launch({ command: 'curl secret-url', env: { TOKEN: 'secret' } }) }, owner, '/bin/bash').join(' ')).not.toContain('secret')
    })
})

describe('parseScriptUnits', () => {
    const block = (runId: string, active: string, sub: string, result: string, code: number, status: number) => [`Id=rerun-script-${runId}.service`, `ActiveState=${active}`, `SubState=${sub}`, `Result=${result}`, `ExecMainCode=${code}`, `ExecMainStatus=${status}`].join('\n')

    it('tells what runs from what ended, and how', () => {
        const units = parseScriptUnits(
            [
                block('running', 'active', 'running', 'success', 0, 0),
                block('between', 'activating', 'auto-restart', 'exit-code', 1, 7),
                block('done', 'active', 'exited', 'success', 1, 0),
                block('failed', 'failed', 'failed', 'exit-code', 1, 3),
                block('late', 'failed', 'failed', 'timeout', 2, 15),
                block('killed', 'failed', 'failed', 'signal', 2, 9),
            ].join('\n\n') + '\n',
        )
        expect([...units].filter(([, unit]) => unit.alive).map(([runId]) => runId)).toEqual(['running', 'between'])
        expect(units.get('done')).toEqual({ alive: false, timedOut: false, killed: false, status: 0 })
        expect(units.get('failed')).toMatchObject({ killed: false, status: 3 })
        expect(units.get('late')).toMatchObject({ timedOut: true })
        expect(units.get('killed')).toMatchObject({ killed: true, status: 9 })
    })

    it('reads nothing as no unit', () => {
        expect(parseScriptUnits('').size).toBe(0)
    })
})

describe('how often the units are looked at', () => {
    it('is every second while one just started, then less often', () => {
        const now = 10_000_000
        expect(lookDelay([now - 5_000], now)).toBe(1_000)
        expect(lookDelay([now - 3_600_000], now)).toBe(5_000)
        expect(lookDelay([now - 3_600_000, now - 5_000], now)).toBe(1_000)
    })
})

describe('where it applies', () => {
    it('keeps scripts inside an engine whose cgroup was not split', () => {
        expect(scriptUnitsAvailable()).toBe(false)
    })

    it('names the scope a left command was moved to', () => {
        expect(leftScopeOf('0::/rerun.slice/rerun-scripts.slice/rerun-left-493.scope\n')).toBe('rerun-left-493.scope')
        expect(leftScopeOf('0::/system.slice/rerun.service/work/background\n')).toBeNull()
        expect(leftScopeOf(null)).toBeNull()
    })
})
