import { vi } from 'vitest'

vi.mock('../../remote/access.js', () => import('../../remote/__fixtures__/screen-grants.js'))

const { CHROME, NOTES, connect, newCtx, run, screenHandlers } = await import('../../remote/__fixtures__/screen-bench.js')
const { describe, expect, it } = await import('vitest')
const { grant } = await import('../../remote/__fixtures__/screen-grants.js')
const { FakeRemoteError } = await import('../../remote/__fixtures__/fake-computer.js')
const { endRunScreenSessions, stopScreenSessions, screenCapture } = await import('../../remote/screen-sessions.js')
const { default: sharp } = await import('sharp')

// Grey levels 32 apart: each one is a new view to the screen budget, which forgives 24.
const greyJpeg = async (level: number) => (await sharp({ create: { width: 320, height: 200, channels: 3, background: { r: level, g: level, b: level } } }).jpeg().toBuffer()).toString('base64')

describe('remote_screen', () => {
    it('needs the yes first and touches nothing before it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; instruction: string }
        expect(answer.status).toBe('needs_approval')
        expect(answer.instruction).toContain('screen { app, window }')
        expect(computer.requests).toEqual([])
    })

    it('opens one session on the approved window, then acts in it and answers with a capture of it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        const looked = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as Record<string, unknown>
        expect(looked).toMatchObject({ status: 'done', action: 'look', window: { app: 'Google Chrome', title: 'ChatGPT' }, size: [1200, 800] })
        expect(typeof looked.screenshotId).toBe('string')
        expect(screenCapture(String(looked.capture), 'a1', 's1')?.toString()).toBe('fake-jpeg')
        expect(screenCapture(String(looked.capture), 'a1', 'another conversation')).toBeNull()

        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 640, y: 420, target: 'Generate' })
        expect(computer.requests.map(request => request.method)).toEqual(['screen.windows', 'screen.begin', 'screen.capture', 'screen.act', 'screen.capture'])
        expect(computer.requests[1].params).toMatchObject({ windowId: 'w1', coworker: { id: 'a1', name: 'Julia' } })
        expect(computer.requests[3].params).toMatchObject({ session: 'sess-1', action: { action: 'click', x: 640, y: 420, button: 'left', double: false } })
        endRunScreenSessions(ctx)
    })

    it('refuses keys that would leave the window, without sending them', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'Command+Tab' })) as { status: string; reason: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(computer.requests.some(request => request.method === 'screen.act')).toBe(false)
        endRunScreenSessions(ctx)
    })

    it('reads the keys of a Windows computer: ctrl+arrows type, the Windows key is refused with a hint', async () => {
        const computer = await connect({ facts: { os: 'win' }, handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const word = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'ctrl+left' })) as { status: string }
        expect(word.status).toBe('done')
        const desktop = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'cmd+a' })) as { status: string; reason: string; message: string }
        expect(desktop).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(desktop.message).toContain('on Windows, shortcuts take ctrl')
        const switcher = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'key', keys: 'Alt+Tab' })) as { reason: string }
        expect(switcher.reason).toBe('outside_window')
        expect(computer.requests.filter(request => request.method === 'screen.act').map(request => (request.params as { action: unknown }).action)).toEqual([{ action: 'key', keys: 'ctrl+left' }])
        endRunScreenSessions(ctx)
    })

    it('passes on a click outside the window, and lets the coworker aim again', async () => {
        await connect({
            handlers: screenHandlers({
                'screen.act': () => {
                    throw new FakeRemoteError('outside_window', 'That point is outside Google Chrome.')
                },
            }),
        })
        grant()
        const ctx = newCtx()
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 5000, y: 10 })) as { status: string; reason: string; message: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'outside_window' })
        expect(answer.message).toContain('aim inside it')
        const again = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
        expect(again.status).toBe('done')
        endRunScreenSessions(ctx)
    })

    it('ends the session when the person takes the screen back, and spends the yes', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        computer.send({ type: 'event', event: 'screen.ended', session: 'sess-1', reason: 'taken_back' })
        await new Promise(done => setTimeout(done, 50))
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 1, y: 1 })) as { status: string; reason: string; instruction: string }
        expect(answer).toMatchObject({ status: 'ended', reason: 'taken_back' })
        expect(answer.instruction).toContain('took the screen back')
        const after = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }
        expect(after.status).toBe('needs_approval')
    })

    it('stops from the chat: the computer is told, and the next call reads it', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(stopScreenSessions('a1', 's1')).toBe(1)
        await new Promise(done => setTimeout(done, 50))
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { session: 'sess-1', reason: 'stopped' } })
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'ended', reason: 'stopped' })
    })

    it('gives the screen back with done', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'done', summary: '3 thumbnails saved' })).toMatchObject({ status: 'gave_back', summary: '3 thumbnails saved' })
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { reason: 'done' } })
    })

    it('says a locked computer once, then stops asking it for the rest of the run', async () => {
        const computer = await connect({
            handlers: screenHandlers({
                'screen.begin': () => {
                    throw new FakeRemoteError('locked', 'The screen is locked.')
                },
            }),
        })
        grant()
        const ctx = newCtx()
        const first = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string; message: string }
        expect(first).toMatchObject({ status: 'refused', reason: 'locked' })
        expect(first.message).toContain('do not retry')
        const sent = computer.requests.length
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toEqual(first)
        expect(computer.requests).toHaveLength(sent)
    })

    it('names the missing macOS permission', async () => {
        await connect({
            handlers: screenHandlers({
                'screen.begin': () => {
                    throw new FakeRemoteError('permission', 'Screen Recording is off for Rerun.')
                },
            }),
        })
        grant()
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { reason: string; message: string }
        expect(answer.reason).toBe('permission')
        expect(answer.message).toContain('Screen Recording is off for Rerun.')
        expect(answer.message).toContain('desktop app (My account › This computer) on #studio-pc')
    })

    it('opens the session on the window the card showed, even once another one of the app is in front', async () => {
        const OTHER_CHROME = { ...CHROME, id: 'w3', title: 'ChatGPT – Images' }
        const computer = await connect({ handlers: screenHandlers({ 'screen.windows': () => ({ windows: [OTHER_CHROME, CHROME, NOTES] }) }) })
        grant({ app: 'Google Chrome', title: null }, 'w1')
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        expect(computer.requests[1]).toMatchObject({ method: 'screen.begin', params: { windowId: 'w1' } })
        endRunScreenSessions(ctx)
    })

    it('refuses the session when the window the card showed was closed', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant({ app: 'Google Chrome', title: 'ChatGPT' }, 'w9')
        const answer = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'window_closed' })
        expect(computer.requests.some(request => request.method === 'screen.begin')).toBe(false)
    })

    it('refuses the session on a window moved to another desktop since the card, and ends it when one moves there', async () => {
        const computer = await connect({ facts: { os: 'win' }, handlers: screenHandlers({ 'screen.windows': () => ({ windows: [{ ...CHROME, otherDesktop: true }, NOTES] }) }) })
        grant({ app: 'Google Chrome', title: 'ChatGPT' }, 'w1')
        const refused = (await run(newCtx(), 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason: string; message: string }
        expect(refused).toMatchObject({ status: 'refused', reason: 'other_desktop' })
        expect(refused.message).toMatch(/Chrome window is on another desktop of #studio-pc\. The user moves it to the desktop they are on/)
        expect(computer.requests.some(request => request.method === 'screen.begin')).toBe(false)
        await computer.close()

        await connect({
            facts: { os: 'win' },
            handlers: screenHandlers({
                'screen.act': () => {
                    throw new FakeRemoteError('other_desktop', 'The Chrome window is on another desktop of this PC.')
                },
            }),
        })
        grant()
        const ctx = newCtx()
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'done' })
        const moved = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 10, y: 10 })) as { status: string; reason: string; message: string }
        expect(moved).toMatchObject({ status: 'refused', reason: 'other_desktop' })
        expect(moved.message).toContain('on another desktop of this PC.')
        expect(moved.message).not.toContain('went through')
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'needs_approval' })
    })

    it('says the click went through when the window moved to another desktop right after it', async () => {
        let captures = 0
        await connect({
            facts: { os: 'win' },
            handlers: screenHandlers({
                'screen.capture': async () => {
                    if (++captures > 1) throw new FakeRemoteError('other_desktop', 'The Chrome window is on another desktop of this PC.')
                    return { jpegBase64: await greyJpeg(32), width: 320, height: 200, scale: 1 }
                },
            }),
        })
        grant()
        const ctx = newCtx()
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'done' })
        const moved = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click', x: 10, y: 10 })) as { status: string; reason: string; message: string }
        expect(moved).toMatchObject({ status: 'refused', reason: 'other_desktop' })
        expect(moved.message).toMatch(/^Your click went through, then the window moved: The Chrome window is on another desktop of this PC\./)
    })

    it('takes the yes back when Stop was pressed before the session began', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        await new Promise(done => setTimeout(done, 5))
        expect(stopScreenSessions('a1', 's1')).toBe(0)
        const ctx = newCtx()
        expect(await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })).toMatchObject({ status: 'ended', reason: 'stopped' })
        expect(computer.requests).toEqual([])
    })

    it('lets the coworker fix a call it got wrong, without spending a capture', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        const answer = (await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'click' })) as { status: string; reason: string; message: string }
        expect(answer).toMatchObject({ status: 'refused', reason: 'invalid' })
        expect(answer.message).toContain('Fix the call and try again.')
        expect(answer.message).not.toContain('do not retry')
        expect(computer.requests.filter(request => request.method === 'screen.capture')).toHaveLength(1)
        expect((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string }).toMatchObject({ status: 'done' })
        endRunScreenSessions(ctx)
    })

    it('carries a CLI coworker on to a new stretch after 60 captures, the way its own desktop does', async () => {
        let shot = 0
        await connect({ handlers: screenHandlers({ 'screen.capture': async () => ({ jpegBase64: await greyJpeg((shot++ % 8) * 32), width: 320, height: 200, scale: 1 }) }) })
        grant()
        const ctx = { ...(newCtx() as object), provider: 'claude' } as never
        try {
            const answers: { status: string; reason?: string; message?: string }[] = []
            for (let i = 0; i < 61; i++) answers.push((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason?: string; message?: string })
            expect(answers.slice(0, 60).every(answer => answer.status === 'done')).toBe(true)
            expect(answers[60]).toMatchObject({ status: 'refused', reason: 'carry-on' })
            expect(answers[60].message).toContain('the 60 screenshots of this stretch')
        } finally {
            endRunScreenSessions(ctx)
        }
    })

    it('stops a coworker going in circles on a window that never changes', async () => {
        await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        const answers: { status: string; reason?: string }[] = []
        for (let i = 0; i < 13; i++) answers.push((await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })) as { status: string; reason?: string })
        expect(answers.slice(0, 12).every(answer => answer.status === 'done')).toBe(true)
        expect(answers[12]).toMatchObject({ status: 'refused', reason: 'stuck' })
        endRunScreenSessions(ctx)
    })

    it('ends what the run still drives when the run is over', async () => {
        const computer = await connect({ handlers: screenHandlers() })
        grant()
        const ctx = newCtx()
        await run(ctx, 'remote_screen', { computer: '#studio-pc', action: 'look' })
        endRunScreenSessions(ctx)
        await new Promise(done => setTimeout(done, 50))
        expect(computer.requests.at(-1)).toMatchObject({ method: 'screen.end', params: { session: 'sess-1', reason: 'done' } })
    })
})
