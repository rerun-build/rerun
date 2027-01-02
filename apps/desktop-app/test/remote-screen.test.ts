import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RemoteOs, RemoteScreenEndReason } from '@rerun/contracts'
import { describe, expect, it, vi } from 'vitest'
import { coveredBy, ScreenController, ScreenFailure, type ScreenDeps, type ScreenPermissions } from '../src/main/remote-computer/screen/controller'
import type { HelperState, HelperWindow } from '../src/main/remote-computer/screen/helper'
import type { ScreenOverlayView } from '../src/shared/ipc-channels'
import { ComputerWorker } from '../src/worker/computer-worker'

const CHROME: HelperWindow = { id: '42', pid: 900, app: 'Google Chrome', title: 'ChatGPT', x: 100, y: 50, width: 1200, height: 800 }
const NOTES: HelperWindow = { id: '43', pid: 901, app: 'Notes', title: 'Video ideas', x: 0, y: 0, width: 500, height: 400 }
const JULIA = { id: 'a1', name: 'Julia' }

type Hit = { windowId: string; pid: number; owner?: string } | Record<string, never>

function setup(options: { os?: RemoteOs; permissions?: Partial<ScreenPermissions>; state?: Partial<HelperState>; windows?: HelperWindow[]; hit?: (x: number, y: number) => Hit; onRequest?: (cmd: string) => void; raiseStaysBehind?: boolean } = {}) {
    const requests: { cmd: string; fields: Record<string, unknown> }[] = []
    const ended: { computerId: string; session: string; reason: RemoteScreenEndReason }[] = []
    const shown: ScreenOverlayView[] = []
    let clock = 1_000
    let windows = options.windows ?? [CHROME, NOTES]
    const shortcut = { register: vi.fn<(onPress: () => void) => void>(), unregister: vi.fn() }
    const deps: ScreenDeps = {
        os: options.os ?? 'mac',
        helper: {
            windows: async () => windows,
            state: async () => ({ locked: false, displayAsleep: false, accessibility: true, ...options.state }),
            request: async (cmd, fields = {}) => {
                requests.push({ cmd, fields })
                options.onRequest?.(cmd)
                if (cmd === 'raise' && !options.raiseStaysBehind) windows = [...windows.filter(item => item.id === fields.windowId), ...windows.filter(item => item.id !== fields.windowId)]
                if (cmd === 'windowAt') return options.hit?.(Number(fields.x), Number(fields.y)) ?? { windowId: CHROME.id, pid: CHROME.pid }
                return {}
            },
        },
        permissions: () => ({ screenRecording: true, accessibility: true, ...options.permissions }),
        capture: async () => ({ jpeg: Buffer.from('jpeg'), width: 600, height: 400 }),
        overlay: { show: view => shown.push(view), hide: () => {}, passThroughIds: () => ['7'], bannerIds: () => ['8'] },
        onEnded: (computerId, session, reason) => ended.push({ computerId, session, reason }),
        onChange: () => {},
        shortcut,
        now: () => clock,
    }
    return {
        controller: new ScreenController(deps),
        requests,
        ended,
        shown,
        shortcut,
        tick: (ms: number) => (clock += ms),
        closeWindows: () => (windows = []),
        setWindows: (next: HelperWindow[]) => (windows = next),
    }
}

async function failure(promise: Promise<unknown>): Promise<ScreenFailure> {
    try {
        await promise
    } catch (err) {
        if (err instanceof ScreenFailure) return err
        throw err
    }
    throw new Error('expected a refusal')
}

async function begun(setupResult = setup()) {
    const { controller } = setupResult
    const { session } = (await controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA })) as { session: string }
    await controller.handle('c1', 'screen.capture', { session, maxWidth: 600 })
    return { ...setupResult, session }
}

describe('screen control on this Mac', () => {
    it('lists the open windows once Screen Recording is on', async () => {
        const { controller } = setup()
        expect(await controller.handle('c1', 'screen.windows', {})).toEqual({
            windows: [
                { id: '42', app: 'Google Chrome', title: 'ChatGPT', bounds: { x: 100, y: 50, width: 1200, height: 800 } },
                { id: '43', app: 'Notes', title: 'Video ideas', bounds: { x: 0, y: 0, width: 500, height: 400 } },
            ],
        })
        expect((await failure(setup({ permissions: { screenRecording: false } }).controller.handle('c1', 'screen.windows', {}))).code).toBe('permission')
    })

    it('refuses with the reason: a missing permission, a locked or sleeping screen', async () => {
        const accessibility = await failure(setup({ permissions: { accessibility: false } }).controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA }))
        expect([accessibility.code, accessibility.message]).toEqual(['permission', 'Accessibility is off for Rerun on this Mac.'])
        expect((await failure(setup({ state: { locked: true } }).controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA }))).code).toBe('locked')
        expect((await failure(setup({ state: { displayAsleep: true } }).controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA }))).code).toBe('asleep')
        expect((await failure(setup().controller.handle('c1', 'screen.begin', { windowId: '99', coworker: JULIA }))).code).toBe('not_found')
    })

    it('begins on the window, watches the person, shows the banner and the shortcut to stop', async () => {
        const { requests, shown, shortcut, controller } = await begun()
        expect(requests.map(request => request.cmd)).toEqual(['watch', 'raise'])
        expect(shown.at(-1)).toMatchObject({ phase: 'driving', app: 'Chrome', coworker: JULIA, bounds: { x: 100, y: 50, width: 1200, height: 800 } })
        expect(shortcut.register).toHaveBeenCalledOnce()
        expect(controller.current).toEqual({ coworker: 'Julia', app: 'Chrome' })
    })

    it('turns a pixel of the capture into a point of the screen inside the window', async () => {
        const { controller, requests, session, shown } = await begun()
        await controller.handle('c1', 'screen.act', { session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } })
        expect(requests.at(-1)).toEqual({ cmd: 'click', fields: { x: 700, y: 450, button: 'left', double: false } })
        expect(shown.at(-1)?.cursor).toEqual({ x: 700, y: 450 })
    })

    it('tells the overlay whether a window of another app covers the driven one', async () => {
        const slack: HelperWindow = { id: '50', pid: 902, app: 'Slack', title: 'general', x: 400, y: 300, width: 600, height: 400 }
        const chromePopup: HelperWindow = { id: '51', pid: CHROME.pid, app: 'Google Chrome', title: 'Sign in', x: 400, y: 300, width: 400, height: 500 }
        const beside: HelperWindow = { ...slack, x: 1400 }
        expect(coveredBy([slack, CHROME], CHROME)).toBe(true)
        expect(coveredBy([chromePopup, CHROME], CHROME)).toBe(false)
        expect(coveredBy([beside, CHROME], CHROME)).toBe(false)
        expect(coveredBy([CHROME, slack], CHROME)).toBe(false)

        const { controller, session, shown, setWindows } = await begun()
        expect(shown.at(-1)?.windowVisible).toBe(true)
        setWindows([slack, CHROME, NOTES])
        await controller.handle('c1', 'screen.capture', { session, maxWidth: 600 })
        expect(shown.at(-1)?.windowVisible).toBe(false)
        await controller.handle('c1', 'screen.act', { session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } })
        expect(shown.at(-1)?.windowVisible).toBe(true)
    })

    it('outlines the window again as soon as typing raises it, without waiting for a capture', async () => {
        const slack: HelperWindow = { id: '50', pid: 902, app: 'Slack', title: 'general', x: 400, y: 300, width: 600, height: 400 }
        const { controller, session, shown, setWindows } = await begun()
        setWindows([slack, CHROME, NOTES])
        await controller.handle('c1', 'screen.capture', { session, maxWidth: 600 })
        expect(shown.at(-1)?.windowVisible).toBe(false)
        await controller.handle('c1', 'screen.act', { session, action: { action: 'type', text: 'hello' } })
        expect(shown.at(-1)?.windowVisible).toBe(true)
    })

    it('outlines the window again once the system puts it in front, a moment after the action', async () => {
        vi.useFakeTimers()
        try {
            const slack: HelperWindow = { id: '50', pid: 902, app: 'Slack', title: 'general', x: 400, y: 300, width: 600, height: 400 }
            const { controller, session, shown, setWindows } = await begun(setup({ raiseStaysBehind: true }))
            setWindows([slack, CHROME, NOTES])
            await controller.handle('c1', 'screen.capture', { session, maxWidth: 600 })
            await controller.handle('c1', 'screen.act', { session, action: { action: 'type', text: 'hello' } })
            expect(shown.at(-1)?.windowVisible).toBe(false)
            setWindows([CHROME, slack, NOTES])
            await vi.advanceTimersByTimeAsync(600)
            expect(shown.at(-1)?.windowVisible).toBe(true)
        } finally {
            vi.useRealTimers()
        }
    })

    it('keeps the window hidden when a window kept on top stays above it after the raise', async () => {
        const call: HelperWindow = { id: '60', pid: 903, app: 'Zoom', title: 'Meeting', x: 1100, y: 700, width: 320, height: 200 }
        const { controller, session, shown, setWindows } = await begun(setup({ raiseStaysBehind: true }))
        setWindows([call, CHROME, NOTES])
        await controller.handle('c1', 'screen.act', { session, action: { action: 'move', x: 300, y: 200 } })
        expect(shown.at(-1)?.windowVisible).toBe(false)
    })

    it('refuses a point outside the window and keys that would leave it', async () => {
        const { controller, session, requests } = await begun()
        const outside = await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'click', x: 600, y: 10, button: 'left', double: false } }))
        expect([outside.code, outside.message]).toEqual(['outside_window', 'That point is outside the Google Chrome window.'])
        expect((await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'cmd+tab' } }))).code).toBe('outside_window')
        expect(requests.some(request => request.cmd === 'click' || request.cmd === 'key')).toBe(false)
    })

    it('refuses a click where something covers the window, and lets one through on a menu of the same app', async () => {
        const covered = await begun(setup({ hit: () => ({ windowId: '77', pid: 300 }) }))
        const refused = await failure(covered.controller.handle('c1', 'screen.act', { session: covered.session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } }))
        expect([refused.code, refused.message]).toEqual(['outside_window', 'Something covers the Google Chrome window at that point.'])
        expect(covered.requests.find(request => request.cmd === 'windowAt')?.fields).toEqual({ x: 700, y: 450, ignore: ['7'] })
        expect(covered.requests.some(request => request.cmd === 'click')).toBe(false)
        expect((await failure(covered.controller.handle('c1', 'screen.act', { session: covered.session, action: { action: 'scroll', x: 10, y: 10, direction: 'down', amount: 3 } }))).code).toBe('outside_window')

        const menu = await begun(setup({ hit: () => ({ windowId: '88', pid: CHROME.pid }) }))
        await menu.controller.handle('c1', 'screen.act', { session: menu.session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } })
        expect(menu.requests.at(-1)?.cmd).toBe('click')
    })

    it('types an emoji whole, never half of it in one chunk', async () => {
        const { controller, session, requests } = await begun()
        const text = `${'a'.repeat(39)}😀b`
        await controller.handle('c1', 'screen.act', { session, action: { action: 'type', text } })
        const typed = requests.filter(request => request.cmd === 'type').map(request => String(request.fields.text))
        expect(typed).toEqual([`${'a'.repeat(39)}😀`, 'b'])
    })

    it('lets the person take the screen back with the mouse in the middle of some typing', async () => {
        let controller: ScreenController | null = null
        let typed = 0
        const result = await begun(
            setup({
                onRequest: cmd => {
                    if (cmd === 'type' && ++typed === 1) controller?.human('mouse')
                },
            }),
        )
        controller = result.controller
        const stopped = await failure(result.controller.handle('c1', 'screen.act', { session: result.session, action: { action: 'type', text: 'x'.repeat(200) } }))
        expect(stopped.code).toBe('taken_back')
        expect(typed).toBe(1)
        expect(result.ended.map(end => end.reason)).toEqual(['taken_back'])
    })

    it('lets go the moment the person moves the mouse, and tells the engine', async () => {
        const { controller, session, ended, shown, tick } = await begun()
        await controller.handle('c1', 'screen.act', { session, action: { action: 'move', x: 10, y: 10 } })
        controller.human('mouse')
        expect(ended).toEqual([])
        tick(1_000)
        controller.human('mouse')
        expect(ended).toEqual([{ computerId: 'c1', session, reason: 'taken_back' }])
        expect(shown.at(-1)?.phase).toBe('taken-back')
        expect((await failure(controller.handle('c1', 'screen.capture', { session, maxWidth: 600 }))).code).toBe('no_session')
    })

    it('a key typed by the person always takes the screen back, even right after an action', async () => {
        const { controller, session, ended } = await begun()
        await controller.handle('c1', 'screen.act', { session, action: { action: 'move', x: 10, y: 10 } })
        controller.human('keyboard')
        expect(ended.map(end => end.reason)).toEqual(['taken_back'])
    })

    it('ends quietly when the engine ends it, and says the coworker is done', async () => {
        const { controller, session, ended, shown, shortcut, requests } = await begun()
        expect(await controller.handle('c1', 'screen.end', { session, reason: 'done' })).toEqual({ ended: true })
        expect(ended).toEqual([])
        expect(shown.at(-1)?.phase).toBe('done')
        expect(shortcut.unregister).toHaveBeenCalled()
        expect(requests.at(-1)).toEqual({ cmd: 'watch', fields: { on: false } })
    })

    it('ends with the reason when the window is closed', async () => {
        const result = await begun()
        result.closeWindows()
        expect((await failure(result.controller.handle('c1', 'screen.act', { session: result.session, action: { action: 'type', text: 'hello' } }))).code).toBe('not_found')
        expect(result.ended.map(end => end.reason)).toEqual(['window_closed'])
    })

    it('keeps one coworker at a time on the screen', async () => {
        const { controller } = await begun()
        expect((await failure(controller.handle('c1', 'screen.begin', { windowId: '43', coworker: { id: 'a2', name: 'Max' } }))).code).toBe('busy')
    })
})

describe('screen control on a Windows PC', () => {
    const NOTEPAD: HelperWindow = { id: '3014', pid: 700, app: 'Notepad', title: 'notes.txt', x: 0, y: 0, width: 900, height: 700 }
    const TASK_MANAGER: HelperWindow = { id: '3020', pid: 4, app: 'Task Manager', title: 'Task Manager', x: 0, y: 0, width: 800, height: 600, elevated: true }

    it('reads the keys for Windows: ctrl+arrows stay in the window, Alt+Tab and the Windows key leave it', async () => {
        const { controller, session, requests } = await begun(setup({ os: 'win' }))
        await controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'ctrl+left ctrl+shift+right' } })
        expect(requests.filter(request => request.cmd === 'key').map(request => request.fields.combo)).toEqual(['ctrl+left', 'ctrl+shift+right'])
        expect((await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'alt+tab' } }))).code).toBe('outside_window')
        const windowsKey = await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'cmd+a' } }))
        expect(windowsKey.code).toBe('outside_window')
        expect(windowsKey.message).toContain('on Windows, shortcuts take ctrl')
        expect((await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'ctrl+shift+w' } }))).code).toBe('outside_window')
        const twoKeys = await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'ctrl+a alt+x+tab' } }))
        expect(twoKeys.code).toBe('invalid')
        expect(twoKeys.message).toContain('names two keys')
        expect(requests.filter(request => request.cmd === 'key').map(request => request.fields.combo)).toEqual(['ctrl+left', 'ctrl+shift+right'])
    })

    it('reads the keys for Linux: ctrl+arrows stay in the window, the Super key and the desktop shortcuts leave it', async () => {
        const { controller, session, requests } = await begun(setup({ os: 'linux' }))
        await controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'ctrl+left ctrl+l' } })
        expect(requests.filter(request => request.cmd === 'key').map(request => request.fields.combo)).toEqual(['ctrl+left', 'ctrl+l'])
        const superKey = await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys: 'cmd+a' } }))
        expect(superKey.code).toBe('outside_window')
        expect(superKey.message).toContain('on Linux, shortcuts take ctrl')
        for (const keys of ['alt+f2', 'ctrl+alt+right', 'ctrl+alt+f3', 'ctrl+alt+l']) expect((await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'key', keys } }))).code).toBe('outside_window')
        expect(requests.filter(request => request.cmd === 'key')).toHaveLength(2)
    })

    it('tells the engine that a Wayland session lists only the windows of X11 apps', async () => {
        const wayland = setup({ os: 'linux', state: { wayland: true }, windows: [NOTES] })
        expect(await wayland.controller.handle('c1', 'screen.windows', {})).toEqual({ windows: [{ id: '43', app: 'Notes', title: 'Video ideas', bounds: { x: 0, y: 0, width: 500, height: 400 } }], wayland: true })
        expect(await setup({ os: 'linux', windows: [NOTES] }).controller.handle('c1', 'screen.windows', {})).not.toHaveProperty('wayland')
    })

    it('lets go of the watch when Windows keeps another window in front', async () => {
        const { controller, requests } = setup({ os: 'win', onRequest: cmd => {
            if (cmd === 'raise') throw new Error('Windows kept another window in front of the Google Chrome window.')
        } })
        await expect(controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA })).rejects.toThrow('kept another window in front')
        expect(requests.filter(request => request.cmd === 'watch').map(request => request.fields.on)).toEqual([true, false])
        expect(controller.current).toBeNull()
    })

    it('raises the window by its id', async () => {
        const { requests } = await begun(setup({ os: 'win', windows: [CHROME, NOTEPAD] }))
        expect(requests.find(request => request.cmd === 'raise')?.fields).toMatchObject({ windowId: CHROME.id, pid: CHROME.pid })
    })

    it('lists a window run as administrator as such, and refuses to begin on it', async () => {
        const { controller, requests } = setup({ os: 'win', windows: [TASK_MANAGER, NOTEPAD] })
        const { windows } = (await controller.handle('c1', 'screen.windows', {})) as { windows: { id: string; elevated?: boolean }[] }
        expect(windows.map(window => [window.id, window.elevated ?? false])).toEqual([
            ['3020', true],
            ['3014', false],
        ])
        const refused = await failure(controller.handle('c1', 'screen.begin', { windowId: '3020', coworker: JULIA }))
        expect(refused.code).toBe('elevated')
        expect(refused.message).toContain('runs as administrator')
        expect(requests.some(request => request.cmd === 'watch' || request.cmd === 'raise')).toBe(false)
    })

    // RER-1694: Windows cloaks the windows of its other virtual desktops; they used to read as closed.
    it('lists a window of another desktop as such, after the ones on screen, refuses to begin on it, and lets it cover nothing', async () => {
        const AUDIALS: HelperWindow = { id: '3030', pid: 880, app: 'Audials', title: 'Audials One', x: 0, y: 0, width: 1400, height: 900, otherDesktop: true }
        const CHROME_AWAY: HelperWindow = { ...CHROME, id: '3040', title: 'Gmail', otherDesktop: true }
        const { controller, requests } = setup({ os: 'win', windows: [AUDIALS, CHROME_AWAY, NOTEPAD, CHROME] })
        const { windows } = (await controller.handle('c1', 'screen.windows', {})) as { windows: { id: string; otherDesktop?: boolean }[] }
        expect(windows.map(window => [window.id, window.otherDesktop ?? false])).toEqual([
            ['3014', false],
            [CHROME.id, false],
            ['3030', true],
            ['3040', true],
        ])
        const refused = await failure(controller.handle('c1', 'screen.begin', { windowId: '3030', coworker: JULIA }))
        expect(refused.code).toBe('other_desktop')
        expect(refused.message).toBe('The Audials window is on another desktop of this PC.')
        expect(requests.some(request => request.cmd === 'watch' || request.cmd === 'raise')).toBe(false)
        expect(coveredBy([AUDIALS, NOTEPAD], NOTEPAD)).toBe(false)
    })

    it('ends the session when the window moves to another desktop, before any click lands on the one on screen', async () => {
        const { controller, session, requests, ended, setWindows } = await begun(setup({ os: 'win', windows: [CHROME, NOTEPAD] }))
        setWindows([{ ...CHROME, otherDesktop: true }, NOTEPAD])
        const moved = await failure(controller.handle('c1', 'screen.act', { session, action: { action: 'click', x: 10, y: 10, button: 'left', double: false } }))
        expect(moved.code).toBe('other_desktop')
        expect(moved.message).toBe('The Chrome window is on another desktop of this PC.')
        expect(requests.some(request => request.cmd === 'click')).toBe(false)
        expect(ended.map(end => end.reason)).toEqual(['window_closed'])
        expect(controller.current).toBeNull()
    })

    // Brave opens its file picker in a utility process of its own: another pid, owned by the page's window.
    const BRAVE: HelperWindow = { id: '42', pid: 7152, app: 'Brave Browser', title: 'Upload test - Brave', x: 25, y: 15, width: 1555, height: 980 }
    const PICKER: HelperWindow = { id: '393618', pid: 4736, app: 'Brave Browser', title: 'This page wants to open', x: 36, y: 15, width: 940, height: 710, owner: BRAVE.id }

    it('keeps the file picker the window opened as part of it, though it runs in another process', async () => {
        const { controller, session, requests, shown, setWindows } = await begun(setup({ os: 'win', windows: [BRAVE], raiseStaysBehind: true, hit: () => ({ windowId: PICKER.id, pid: PICKER.pid, owner: BRAVE.id }) }))
        setWindows([PICKER, BRAVE])
        await controller.handle('c1', 'screen.capture', { session, maxWidth: 600 })
        expect(shown.at(-1)?.windowVisible).toBe(true)
        await controller.handle('c1', 'screen.act', { session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } })
        expect(requests.at(-1)?.cmd).toBe('click')
        expect(coveredBy([PICKER, BRAVE], BRAVE)).toBe(false)
        expect(coveredBy([{ ...PICKER, owner: undefined }, BRAVE], BRAVE)).toBe(true)
    })

    it('offers the file picker only through the window that opened it', async () => {
        const withOwner = setup({ os: 'win', windows: [PICKER, BRAVE] })
        const listed = (await withOwner.controller.handle('c1', 'screen.windows', {})) as { windows: { id: string }[] }
        expect(listed.windows.map(window => window.id)).toEqual([BRAVE.id])

        const ownerHidden = setup({ os: 'win', windows: [PICKER] })
        const alone = (await ownerHidden.controller.handle('c1', 'screen.windows', {})) as { windows: { id: string }[] }
        expect(alone.windows.map(window => window.id)).toEqual([PICKER.id])
    })

    for (const os of ['win', 'mac'] as const) {
        it(`names what covers the window on ${os === 'win' ? 'Windows' : 'a Mac'}: the banner of the screen control, or the app on top`, async () => {
            const banner = await begun(setup({ os, hit: () => ({ windowId: '8', pid: 1 }) }))
            const underBanner = await failure(banner.controller.handle('c1', 'screen.act', { session: banner.session, action: { action: 'click', x: 300, y: 5, button: 'left', double: false } }))
            expect([underBanner.code, underBanner.message]).toEqual(['outside_window', 'The banner at the top of the screen, which lets the person stop you, covers the top of the Google Chrome window at that point: use the keyboard for what is under it.'])

            const slack: HelperWindow = { id: '50', pid: 902, app: 'Slack', title: 'general', x: 400, y: 300, width: 600, height: 400 }
            const covered = await begun(setup({ os, windows: [CHROME, slack], hit: () => ({ windowId: slack.id, pid: slack.pid }) }))
            const underSlack = await failure(covered.controller.handle('c1', 'screen.act', { session: covered.session, action: { action: 'click', x: 300, y: 200, button: 'left', double: false } }))
            expect(underSlack.message).toBe('A Slack window covers the Google Chrome window at that point.')
            expect(covered.requests.some(request => request.cmd === 'click')).toBe(false)
        })
    }

    it('says why the watch could not start, without naming a Mac permission', async () => {
        const { controller } = setup({ os: 'win', onRequest: cmd => {
            if (cmd === 'watch') throw new Error('Windows did not let Rerun watch the mouse and keyboard.')
        } })
        const refused = await failure(controller.handle('c1', 'screen.begin', { windowId: '42', coworker: JULIA }))
        expect(refused.message).toBe('Windows did not let Rerun watch the mouse and keyboard.')
    })
})

describe('the computer worker and the screen', () => {
    it('hands every screen request to the main process, and refuses it when the screen is off', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'rerun-screen-worker-'))
        const calls: string[] = []
        const make = (capabilities: ('shell' | 'screen')[]) =>
            new ComputerWorker({
                dataDir: dir,
                appVersion: '1.0.0',
                settings: { paused: false, workDir: dir, capabilities },
                send: () => {},
                env: Promise.resolve({}),
                callMain: async (_computerId, method) => {
                    calls.push(method)
                    return { windows: [] }
                },
            })
        const link = { computerId: 'c1', hubOrigin: 'http://hub', token: 't' }
        const on = make(['screen'])
        expect(on.capabilities(link.computerId)).toEqual(['screen'])
        expect(await on.handle({ type: 'req', id: '1', method: 'screen.windows', params: {} }, link)).toEqual({ windows: [] })
        expect(calls).toEqual(['screen.windows'])
        const off = make(['shell'])
        await expect(off.handle({ type: 'req', id: '2', method: 'screen.windows', params: {} }, link)).rejects.toMatchObject({ code: 'capability_off' })
        on.shutdown()
        off.shutdown()
    })
})
