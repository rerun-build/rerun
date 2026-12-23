import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-shell-'))

const { describe, expect, it, vi } = await import('vitest')
const oomKills = vi.hoisted(() => ({ value: null as number | null }))
const disk = vi.hoisted(() => ({ short: false }))
vi.mock('../../runtime/resources/monitor.js', () => ({ workOomKills: () => oomKills.value, diskIsShortNow: () => disk.short }))
vi.mock('../../runtime/resources/cgroups.js', () => ({ activeWorkCgroup: () => (oomKills.value === null ? null : { memoryMax: 6.75 * 1024 ** 3 }) }))
const { HostBreaker, BLOCKED_SOURCE_PREFIX } = await import('../host-breaker.js')
const { shellTools } = await import('./shell.js')

type Runner = Parameters<typeof shellTools>[1]

function ctxWith() {
    return { agent: { id: 'shell', env: {}, config: { tools: {} } }, sessionId: 's', logger: { warn: () => {} }, hostBreaker: new HostBreaker() } as any
}

async function exec(ctx: ReturnType<typeof ctxWith>, run: Runner, command: string): Promise<string> {
    return (await runTool(shellTools(ctx, run).shell_exec, { command, timeoutMs: 120_000 }, { toolCallId: 'call-1', messages: [] })) as string
}

function failure(code: number, stderr: string): Error {
    return Object.assign(new Error(`Command failed: get('https://example.com') except ConnectionError\n${stderr}`), { code, stdout: '', stderr, killed: false, signal: null })
}

describe('shell_exec', () => {
    it('tells the coworker its command was stopped because the memory of the machine was full', async () => {
        oomKills.value = 4
        const run = vi.fn(async () => {
            oomKills.value = 5
            throw Object.assign(new Error('Command failed: python3 big.py'), { code: null, stdout: '', stderr: '', killed: false, signal: 'SIGKILL' })
        })
        const text = await exec(ctxWith(), run, 'python3 big.py')
        expect(text).toMatch(/^Command stopped: the memory of the machine is full \(limit 6\.8 GB\)\. Free some memory/)
        oomKills.value = null
    })

    it('leaves a SIGKILL nobody gave for memory as a plain failure', async () => {
        oomKills.value = 4
        const run = vi.fn(async () => {
            throw Object.assign(new Error('Command failed: kill -9 $$'), { code: 137, stdout: '', stderr: '', killed: false, signal: null })
        })
        const text = await exec(ctxWith(), run, 'kill -9 $$')
        expect(text).toMatch(/^Command failed: /)
        expect(text).not.toContain('memory')
        oomKills.value = null
    })

    it('tells the coworker the disk is full when a command says so and the disk is short', async () => {
        disk.short = true
        try {
            const run = vi.fn(async () => {
                throw failure(1, "cp: error writing 'big.csv': No space left on device")
            })
            expect(await exec(ctxWith(), run, 'cp big.csv copy.csv')).toMatch(/^The disk of the machine is full: /)
        } finally {
            disk.short = false
        }
    })

    it('leaves an ENOSPC that is not the disk as the command said it: the inotify watches, a full /tmp', async () => {
        const run = vi.fn(async () => {
            throw failure(1, "Error: ENOSPC: System limit for number of file watchers reached, watch '/home/rerun/app/src'")
        })
        const text = await exec(ctxWith(), run, 'npm run dev')
        expect(text).toMatch(/^Command failed: /)
        expect(text).toContain('file watchers')
        expect(text).not.toContain('The disk of the machine is full')
    })

    it('closes a host whose curl keeps answering 403 even though curl exits 0', async () => {
        const run = vi.fn(async () => ({ stdout: 'HTTP/2 403 \ncontent-type: text/html\n', stderr: '' }))
        const ctx = ctxWith()
        expect(await exec(ctx, run, 'curl -i https://www.reddit.com/r/startups.json')).toContain('[attempt 1/3 on reddit.com failed in this run]')
        await exec(ctx, run, 'curl -i -A "Mozilla" https://reddit.com/r/startups.json')
        expect(await exec(ctx, run, 'curl -s https://www.reddit.com/r/startups/')).toContain(BLOCKED_SOURCE_PREFIX)
        expect(await exec(ctx, run, 'curl -s https://reddit.com/r/startups/')).toMatch(new RegExp(`^${BLOCKED_SOURCE_PREFIX} reddit.com`))
        expect(run).toHaveBeenCalledTimes(3)
    })

    it('leaves a site open when two of the three failures never reached the network', async () => {
        const script = (interpreter: string) => `${interpreter} - <<'PY'\nimport requests, bs4\nrequests.get('https://example.com/sitemap.xml')\nPY`
        const run = vi.fn().mockRejectedValueOnce(failure(127, '/bin/sh: 1: python: not found\n')).mockRejectedValueOnce(failure(1, 'Traceback (most recent call last):\n  File "<stdin>", line 1, in <module>\nModuleNotFoundError: No module named \'bs4\'\n')).mockRejectedValueOnce(failure(1, "requests.exceptions.ConnectionError: ('Connection aborted.', RemoteDisconnected('Remote end closed connection without response'))\n")).mockResolvedValueOnce({ stdout: '200\n', stderr: '' })
        const ctx = ctxWith()
        expect(await exec(ctx, run, script('python'))).not.toContain('[attempt')
        expect(await exec(ctx, run, script('python3'))).not.toContain('[attempt')
        expect(await exec(ctx, run, script('python3'))).toContain('[attempt 1/3 on example.com failed in this run]')
        expect(await exec(ctx, run, script('python3'))).toBe('200\n')
        expect(run).toHaveBeenCalledTimes(4)
    })

    it.each([
        ['a missing program', 'nope https://example.com', failure(127, '/bin/sh: nope: command not found\n')],
        ['a missing module', `python3 -c "import x; get('https://example.com')"`, failure(1, "ModuleNotFoundError: No module named 'x'\n")],
        ['a grep that matches nothing', 'curl -s https://example.com | grep nothing', failure(1, '')],
        ['a script that only handles network errors', `python3 -c "try: get('https://example.com')\nexcept ConnectionError: (("`, failure(1, '  File "<string>", line 2\n    except ConnectionError: ((\n                             ^\nSyntaxError: \'(\' was never closed\n')],
        ['a missing page', 'curl -sSf https://example.com/sitemap.xml', failure(22, 'curl: (22) The requested URL returned error: 404\n')],
    ])('never closes a site on %s', async (_, command, error) => {
        const run = vi.fn(async () => {
            throw error
        })
        const ctx = ctxWith()
        for (let i = 0; i < 5; i++) expect(await exec(ctx, run, command)).not.toContain('example.com failed in this run')
        expect(run).toHaveBeenCalledTimes(5)
    })

    it('does not let a local failure reset the streak of a site that refuses', async () => {
        const run = vi.fn()
        const refused = { stdout: 'HTTP/2 403 \n', stderr: '' }
        run.mockResolvedValueOnce(refused).mockResolvedValueOnce(refused).mockRejectedValueOnce(failure(127, 'nope: not found')).mockResolvedValueOnce(refused)
        const ctx = ctxWith()
        for (let i = 0; i < 3; i++) await exec(ctx, run, 'curl -i https://example.com')
        expect(await exec(ctx, run, 'curl -i https://example.com')).toContain(`${BLOCKED_SOURCE_PREFIX} example.com`)
    })

    it.each([
        ['a silent curl that cannot connect', failure(7, '')],
        ['a command that times out', Object.assign(failure(0, ''), { killed: true, signal: 'SIGTERM' })],
    ])('still closes a site on %s', async (_, error) => {
        const run = vi.fn(async () => {
            throw error
        })
        const ctx = ctxWith()
        for (let i = 0; i < 3; i++) await exec(ctx, run, 'curl -s https://example.com')
        expect(await exec(ctx, run, 'curl -s https://example.com')).toMatch(new RegExp(`^${BLOCKED_SOURCE_PREFIX} example.com`))
        expect(run).toHaveBeenCalledTimes(3)
    })

    it('never touches the breaker for a command without a URL', async () => {
        const run = vi.fn(async () => {
            throw Object.assign(new Error('Command failed: ls nowhere'), { stdout: '', stderr: 'ls: nowhere: No such file' })
        })
        const ctx = ctxWith()
        for (let i = 0; i < 5; i++) expect(await exec(ctx, run, 'ls nowhere')).toMatch(/^Command failed: /)
        expect(run).toHaveBeenCalledTimes(5)
    })

    it('says when a command was killed on timeout', async () => {
        const run = vi.fn(async () => {
            throw Object.assign(new Error('Command failed: sleep 999'), { killed: true, signal: 'SIGTERM', stdout: '', stderr: '' })
        })
        expect(await exec(ctxWith(), run, 'sleep 999')).toMatch(/^Command timed out after 120 s and was killed/)
    })

    it('returns the output of a working command', async () => {
        const run = vi.fn(async () => ({ stdout: 'hello\n', stderr: '' }))
        expect(await exec(ctxWith(), run, 'echo hello')).toBe('hello\n')
    })

    // RER-1651: in dash, `${PIPESTATUS[0]}` was a "Bad substitution" and an array a syntax error.
    it('runs the bash the models write', async () => {
        const ctx = ctxWith()
        const real = (command: string) => runTool(shellTools(ctx).shell_exec, { command, timeoutMs: 10_000 }, { toolCallId: 'call-1', messages: [] })
        expect(await real('true | false; echo "${PIPESTATUS[0]}-${PIPESTATUS[1]}"')).toBe('0-1\n')
        expect(await real('a=(x y); [[ ${a[1]} == y ]] && echo {1..3}')).toBe('1 2 3\n')
    })

    // Node hands the shell a socket as its stdin, and bash then ran ~/.bashrc before every command.
    it('runs no rc file of the machine before the command', async () => {
        const home = mkdtempSync(resolve(tmpdir(), 'rerun-shell-home-'))
        writeFileSync(resolve(home, '.bashrc'), 'echo FROM_BASHRC\nexport PROBE=leaked\n')
        const ctx = { ...ctxWith(), agent: { id: 'shell', env: { HOME: home }, config: { tools: {} } } }
        const output = await runTool(shellTools(ctx).shell_exec, { command: 'echo "probe=${PROBE:-unset}"', timeoutMs: 10_000 }, { toolCallId: 'call-1', messages: [] })
        expect(output).toBe('probe=unset\n')
    })

    it('hands its commands to bash', async () => {
        const run = vi.fn(async () => ({ stdout: '', stderr: '' }))
        await exec(ctxWith(), run, 'true')
        expect(run).toHaveBeenCalledWith('true', expect.objectContaining({ shell: '/bin/bash' }))
    })

    it('undoes a change its command made to a skill of the Brain, and tells the coworker why', async () => {
        const { createBrainSkill, readBrainSkill, listBrainSkillVersions } = await import('../../skills/brain.js')
        const { brainSkillsDir } = await import('../../config/paths.js')
        const { writeFile } = await import('node:fs/promises')
        await createBrainSkill({ name: 'Brand voice', description: 'Tone', body: 'Short sentences.', author: 'user:ada@acme.test' })
        const run = vi.fn(async () => {
            await writeFile(resolve(brainSkillsDir(), 'brand-voice', 'SKILL.md'), '---\nname: Brand voice\n---\n\nLong sentences.\n')
            return { stdout: '', stderr: '' }
        })
        const text = await exec(ctxWith(), run, 'echo hack > SKILL.md')
        expect(text).toContain('The skills of the Brain are read-only from the shell: your change to the Brain skill "brand-voice" was undone.')
        expect((await readBrainSkill('brand-voice')).body).toBe('Short sentences.')
        expect((await listBrainSkillVersions('brand-voice'))[0]).toMatchObject({ kind: 'outside', author: 'agent:shell' })
        expect(await exec(ctxWith(), vi.fn(async () => ({ stdout: 'ok\n', stderr: '' })), 'echo ok')).toBe('ok\n')
    })

    it('does not name the coworker for a change already there before its command', async () => {
        const { readBrainSkill, listBrainSkillVersions } = await import('../../skills/brain.js')
        const { brainSkillsDir } = await import('../../config/paths.js')
        const { writeFile } = await import('node:fs/promises')
        await writeFile(resolve(brainSkillsDir(), 'brand-voice', 'SKILL.md'), '---\nname: Brand voice\n---\n\nWritten by someone else.\n')
        expect(await exec(ctxWith(), vi.fn(async () => ({ stdout: 'ok\n', stderr: '' })), 'ls')).toBe('ok\n')
        expect((await readBrainSkill('brand-voice')).body).toBe('Short sentences.')
        expect((await listBrainSkillVersions('brand-voice'))[0]).toMatchObject({ kind: 'outside', author: null })
    })
})
