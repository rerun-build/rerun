import { randomBytes } from 'node:crypto'
import { errorMessage, normalizeScreenCombo, screenAppName, screenKeysLeavingTheWindow, screenKeysRefusal, type RemoteErrorCode, type RemoteOs, type RemoteScreenAction, type RemoteScreenEndReason, type RemoteScreenWindow } from '@rerun/contracts'
import type { ScreenOverlayPhase, ScreenOverlayView } from '../../../shared/ipc-channels'
import type { HelperState, HelperWindow } from './helper'

// A coworker's session on one window of this computer: the window the person said yes to in the chat,
// seen and clicked only there, until the coworker gives it back, the person moves the mouse or types,
// presses Stop, or the computer locks, sleeps or is paused. Free of Electron, for the tests: the app hands
// it the helper, the permissions, the capture and the overlay (`./index.ts`).

export class ScreenFailure extends Error {
    constructor(
        readonly code: RemoteErrorCode,
        message: string,
    ) {
        super(message)
    }
}

export type ScreenPermissions = { screenRecording: boolean; accessibility: boolean }

export type ScreenDeps = {
    // The system the keys are read for: Windows has no ⌘, and its ctrl+arrows stay in the window.
    os: RemoteOs
    helper: { windows(): Promise<HelperWindow[]>; state(): Promise<HelperState>; request(cmd: string, fields?: Record<string, unknown>): Promise<unknown> }
    permissions(): ScreenPermissions
    capture(windowId: string, maxWidth: number): Promise<{ jpeg: Buffer; width: number; height: number }>
    // `passThroughIds`: the windows of the overlay that let every click through, not in the way of one.
    // `bannerIds`: its banner with Stop, which does take clicks.
    overlay: { show(view: ScreenOverlayView): void; hide(): void; passThroughIds(): string[]; bannerIds(): string[] }
    // The session ended on this side: the engine of the link that began it hears why.
    onEnded(computerId: string, session: string, reason: RemoteScreenEndReason): void
    onChange(): void
    shortcut: { register(onPress: () => void): void; unregister(): void }
    now?: () => number
}

type Session = {
    id: string
    computerId: string
    coworker: { id: string; name: string }
    window: HelperWindow
    // The size of the latest capture, which the coworker's coordinates are pixels of.
    capture: { width: number; height: number } | null
    cursor: { x: number; y: number } | null
    // False while a window of another app covers it: the overlay draws nothing over that one then.
    // Read again at each capture, and after each action raises the window, once it is done and a moment later.
    windowVisible: boolean
}

// A mouse event right after one of the coworker's own can be the system's echo of it.
const OWN_MOUSE_ECHO_MS = 250
const TYPE_CHUNK = 40
const POINTER_ACTIONS = new Set<RemoteScreenAction['action']>(['click', 'move', 'drag', 'scroll'])
const MODIFIERS = new Set(['cmd', 'ctrl', 'alt', 'shift'])
const ENDED_SHOWN_MS = 2_500
const RAISE_SETTLE_MS = 600

const screenWindowOf = (window: HelperWindow): RemoteScreenWindow => ({
    id: window.id,
    app: window.app,
    title: window.title,
    bounds: { x: window.x, y: window.y, width: window.width, height: window.height },
    ...(window.elevated ? { elevated: true } : {}),
    ...(window.otherDesktop ? { otherDesktop: true } : {}),
})

const overlaps = (a: HelperWindow, b: HelperWindow): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// The helpers list windows front to back. A menu of the same app, or a dialog the window opened (a file
// picker Chromium runs in another process), is part of the window; one of another desktop covers nothing.
export function coveredBy(windows: readonly HelperWindow[], window: HelperWindow): boolean {
    for (const other of windows) {
        if (other.id === window.id) return false
        if (other.otherDesktop) continue
        if (other.pid !== window.pid && other.owner !== window.id && overlaps(other, window)) return true
    }
    return false
}

// A dialog whose window is listed too is part of that window, its capture and its clicks: offered on its
// own, a coworker would take it up instead and lose its session when it closes. One whose window is not
// listed (a hidden root some apps keep) stays.
function choosableWindows(windows: readonly HelperWindow[]): HelperWindow[] {
    const ids = new Set(windows.map(window => window.id))
    return windows.filter(window => !window.owner || !ids.has(window.owner))
}

const otherDesktopFailure = (window: HelperWindow) => new ScreenFailure('other_desktop', `The ${screenAppName(window.app)} window is on another desktop of this PC.`)

const raiseFields = (window: HelperWindow) => ({ windowId: window.id, pid: window.pid, title: window.title, x: window.x, y: window.y })

export class ScreenController {
    private session: Session | null = null
    private actingUntil = 0
    private hideTimer: NodeJS.Timeout | null = null

    constructor(private readonly deps: ScreenDeps) {}

    private now(): number {
        return this.deps.now?.() ?? Date.now()
    }

    get current(): { coworker: string; app: string } | null {
        return this.session ? { coworker: this.session.coworker.name, app: screenAppName(this.session.window.app) } : null
    }

    private async usable(needs: (keyof ScreenPermissions)[]): Promise<HelperState> {
        const permissions = this.deps.permissions()
        if (needs.includes('screenRecording') && !permissions.screenRecording) throw new ScreenFailure('permission', 'Screen Recording is off for Rerun on this Mac.')
        if (needs.includes('accessibility') && !permissions.accessibility) throw new ScreenFailure('permission', 'Accessibility is off for Rerun on this Mac.')
        const state = await this.deps.helper.state()
        if (state.locked) throw new ScreenFailure('locked', 'The screen is locked.')
        if (state.displayAsleep) throw new ScreenFailure('asleep', 'The screen is asleep.')
        return state
    }

    private sessionOf(computerId: string, id: unknown): Session {
        const session = this.session
        if (!session || session.id !== id || session.computerId !== computerId) throw new ScreenFailure('no_session', 'This screen session is over.')
        return session
    }

    // The window where it is now: the person may have moved it, or closed it.
    private async refresh(session: Session): Promise<HelperWindow> {
        const windows = await this.deps.helper.windows()
        const window = windows.find(item => item.id === session.window.id)
        if (!window) {
            this.finish('window_closed', true)
            throw new ScreenFailure('not_found', `The ${session.window.app} window was closed.`)
        }
        // Moved to another desktop, its clicks and typing would land on the desktop on screen.
        if (window.otherDesktop) {
            this.finish('window_closed', true)
            throw otherDesktopFailure(window)
        }
        session.window = window
        session.windowVisible = !coveredBy(windows, window)
        return window
    }

    private view(session: Session, phase: ScreenOverlayPhase): ScreenOverlayView {
        const { x, y, width, height } = session.window
        return { coworker: session.coworker, app: screenAppName(session.window.app), bounds: { x, y, width, height }, windowVisible: session.windowVisible, cursor: session.cursor, phase }
    }

    async handle(computerId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
        switch (method) {
            case 'screen.windows': {
                const state = await this.usable(['screenRecording'])
                // The desktop on screen first: an engine that does not read `otherDesktop` takes the first window of an app.
                // A Wayland session lists only the windows of X11 apps: the engine says so when the one asked for is not there.
                const choosable = choosableWindows(await this.deps.helper.windows())
                const ordered = [...choosable.filter(window => !window.otherDesktop), ...choosable.filter(window => window.otherDesktop)]
                return { windows: ordered.slice(0, 200).map(screenWindowOf), ...(state.wayland ? { wayland: true } : {}) }
            }
            case 'screen.begin':
                return this.begin(computerId, String(params.windowId), params.coworker as { id: string; name: string })
            case 'screen.end': {
                const session = this.session
                if (session && session.id === params.session && session.computerId === computerId) this.finish(params.reason === 'stopped' ? 'stopped' : 'done', false)
                return { ended: true }
            }
            case 'screen.capture':
                return this.capture(this.sessionOf(computerId, params.session), Number(params.maxWidth) || 1280)
            case 'screen.act':
                return this.act(this.sessionOf(computerId, params.session), params.action as RemoteScreenAction)
            default:
                throw new ScreenFailure('unsupported', `This computer does not run ${method} yet. Update Rerun on it.`)
        }
    }

    private async begin(computerId: string, windowId: string, coworker: { id: string; name: string }) {
        const other = this.session
        if (other && (other.computerId !== computerId || other.coworker.id !== coworker.id)) throw new ScreenFailure('busy', `${other.coworker.name} is using the screen of this computer right now.`)
        await this.usable(['screenRecording', 'accessibility'])
        const window = (await this.deps.helper.windows()).find(item => item.id === windowId)
        if (!window) throw new ScreenFailure('not_found', 'That window is not open any more.')
        if (window.elevated) throw new ScreenFailure('elevated', `The ${screenAppName(window.app)} window runs as administrator: Windows lets no other app click or type in it.`)
        if (window.otherDesktop) throw otherDesktopFailure(window)
        if (other) this.finish('done', false)
        try {
            await this.deps.helper.request('watch', { on: true })
        } catch (err) {
            if (this.deps.os === 'mac') throw new ScreenFailure('permission', 'Accessibility is off for Rerun on this Mac.')
            throw new ScreenFailure('internal', errorMessage(err))
        }
        try {
            await this.deps.helper.request('raise', raiseFields(window))
        } catch (err) {
            void this.deps.helper.request('watch', { on: false }).catch(() => {})
            throw err
        }
        const session: Session = { id: randomBytes(8).toString('hex'), computerId, coworker: { id: String(coworker.id).slice(0, 100), name: String(coworker.name).slice(0, 100) }, window, capture: null, cursor: null, windowVisible: true }
        this.session = session
        if (this.hideTimer) clearTimeout(this.hideTimer)
        this.hideTimer = null
        this.deps.overlay.show(this.view(session, 'driving'))
        this.deps.shortcut.register(() => this.finish('stopped', true))
        this.deps.onChange()
        return { session: session.id, window: screenWindowOf(window) }
    }

    private async capture(session: Session, maxWidth: number) {
        await this.usable(['screenRecording'])
        const window = await this.refresh(session)
        const shot = await this.deps.capture(window.id, maxWidth)
        session.capture = { width: shot.width, height: shot.height }
        this.deps.overlay.show(this.view(session, 'driving'))
        return { jpegBase64: shot.jpeg.toString('base64'), width: shot.width, height: shot.height, scale: shot.width / window.width }
    }

    // A pixel of the latest capture, as a point of the screen inside the window. Anything past the
    // window is refused: the coworker may only act where the person said yes.
    private pointOf(session: Session, x: number, y: number): { x: number; y: number } {
        const capture = session.capture
        if (!capture) throw new ScreenFailure('invalid', 'Look at the window first: coordinates are pixels of its latest capture.')
        if (x < 0 || y < 0 || x >= capture.width || y >= capture.height) throw new ScreenFailure('outside_window', `That point is outside the ${session.window.app} window.`)
        const { window } = session
        return { x: window.x + (x * window.width) / capture.width, y: window.y + (y * window.height) / capture.height }
    }

    // The capture shows the window alone, even under something else: a click lands on whatever is on
    // top at that point. A notification, a system dialog, the Dock or the banner itself refuse it, and
    // the refusal names it; a menu or a list of the same app, or a dialog the window opened, is part of it.
    private async onTop(session: Session, point: { x: number; y: number }): Promise<void> {
        const hit = (await this.deps.helper.request('windowAt', { ...point, ignore: this.deps.overlay.passThroughIds() })) as { windowId?: unknown; pid?: unknown; owner?: unknown }
        const { window } = session
        if (hit.windowId === window.id || hit.pid === window.pid || hit.owner === window.id) return
        if (this.deps.overlay.bannerIds().includes(String(hit.windowId))) {
            throw new ScreenFailure('outside_window', `The banner at the top of the screen, which lets the person stop you, covers the top of the ${window.app} window at that point: use the keyboard for what is under it.`)
        }
        const cover = (await this.deps.helper.windows()).find(item => item.id === hit.windowId)
        throw new ScreenFailure('outside_window', cover?.app ? `A ${screenAppName(cover.app)} window covers the ${window.app} window at that point.` : `Something covers the ${window.app} window at that point.`)
    }

    private async act(session: Session, action: RemoteScreenAction) {
        await this.usable(['accessibility'])
        const window = await this.refresh(session)
        if (action.action === 'key') {
            const leaving = screenKeysLeavingTheWindow(action.keys, this.deps.os)
            if (leaving) throw new ScreenFailure('outside_window', screenKeysRefusal(leaving, this.deps.os, window.app))
            // The helpers press only the last key of a combo: `alt+x+tab` would press Alt+Tab past the check above.
            const tangled = action.keys
                .trim()
                .split(/\s+/)
                .find(combo => normalizeScreenCombo(combo).split('+').filter(part => part && !MODIFIERS.has(part)).length > 1)
            if (tangled) throw new ScreenFailure('invalid', `${tangled} names two keys: press one key at a time, with its modifiers ("shift+tab").`)
        }
        const helper = this.deps.helper
        const pointed = (point: { x: number; y: number }) => {
            session.cursor = point
            this.deps.overlay.show(this.view(session, 'driving'))
        }
        await helper.request('raise', raiseFields(window))
        await this.readVisibility(session, window)
        // The system may echo the coworker's own pointer: the mouse is not the person's then. Typing
        // has no echo, so the person's mouse stops it right away.
        const pointer = POINTER_ACTIONS.has(action.action)
        if (pointer) this.actingUntil = Number.POSITIVE_INFINITY
        try {
            switch (action.action) {
                case 'click': {
                    const point = this.pointOf(session, action.x, action.y)
                    await this.onTop(session, point)
                    pointed(point)
                    await helper.request('click', { ...point, button: action.button, double: action.double })
                    break
                }
                case 'move': {
                    const point = this.pointOf(session, action.x, action.y)
                    pointed(point)
                    await helper.request('move', point)
                    break
                }
                case 'drag': {
                    const from = this.pointOf(session, action.x, action.y)
                    const to = this.pointOf(session, action.toX, action.toY)
                    await this.onTop(session, from)
                    await this.onTop(session, to)
                    pointed(to)
                    await helper.request('drag', { x: from.x, y: from.y, toX: to.x, toY: to.y })
                    break
                }
                case 'scroll': {
                    const point = this.pointOf(session, action.x, action.y)
                    await this.onTop(session, point)
                    pointed(point)
                    const step = action.amount
                    const [dx, dy] = action.direction === 'up' ? [0, step] : action.direction === 'down' ? [0, -step] : action.direction === 'left' ? [step, 0] : [-step, 0]
                    await helper.request('scroll', { ...point, dx, dy })
                    break
                }
                case 'type': {
                    // By code points: half of an emoji is not text the helper can read.
                    const characters = Array.from(action.text)
                    for (let start = 0; start < characters.length; start += TYPE_CHUNK) {
                        if (this.session !== session) throw new ScreenFailure('taken_back', 'The person took the screen back.')
                        await helper.request('type', { text: characters.slice(start, start + TYPE_CHUNK).join('') })
                    }
                    break
                }
                case 'key':
                    for (const combo of action.keys.trim().split(/\s+/).filter(Boolean)) {
                        if (this.session !== session) throw new ScreenFailure('taken_back', 'The person took the screen back.')
                        await helper.request('key', { combo }).catch((err: Error) => {
                            throw new ScreenFailure('invalid', err.message)
                        })
                    }
                    break
            }
        } finally {
            if (pointer) this.actingUntil = this.now() + OWN_MOUSE_ECHO_MS
        }
        if (this.session !== session) throw new ScreenFailure('taken_back', 'The person took the screen back.')
        await this.readVisibility(session, window)
        // The system puts a raised window in front a moment later, sometimes after a short action ends.
        setTimeout(() => void this.readVisibility(session, window).catch(() => {}), RAISE_SETTLE_MS).unref?.()
        return { done: true }
    }

    // Read again, not assumed: a window kept on top (a call, a video in a corner) stays above it.
    private async readVisibility(session: Session, window: HelperWindow): Promise<void> {
        if (this.session !== session) return
        const visible = !coveredBy(await this.deps.helper.windows(), window)
        if (visible === session.windowVisible || this.session !== session) return
        session.windowVisible = visible
        this.deps.overlay.show(this.view(session, 'driving'))
    }

    // The person moved the mouse or typed: the coworker lets go at once.
    human(kind: 'mouse' | 'keyboard'): void {
        if (!this.session) return
        if (kind === 'mouse' && this.now() < this.actingUntil) return
        this.finish('taken_back', true)
    }

    // Stop on the banner, in the tray or with the shortcut; the computer locked, slept or was paused.
    end(reason: Exclude<RemoteScreenEndReason, 'done'>): void {
        if (this.session) this.finish(reason, true)
    }

    // The link the session came from went offline: nobody is left to tell.
    linkGone(computerId: string): void {
        if (this.session?.computerId === computerId) this.finish('disconnected', false)
    }

    private finish(reason: RemoteScreenEndReason, tellEngine: boolean): void {
        const session = this.session
        if (!session) return
        this.session = null
        void this.deps.helper.request('watch', { on: false }).catch(() => {})
        this.deps.shortcut.unregister()
        if (tellEngine) this.deps.onEnded(session.computerId, session.id, reason)
        this.deps.overlay.show(this.view({ ...session, cursor: null }, reason === 'done' ? 'done' : 'taken-back'))
        if (this.hideTimer) clearTimeout(this.hideTimer)
        this.hideTimer = setTimeout(() => {
            this.hideTimer = null
            if (!this.session) this.deps.overlay.hide()
        }, ENDED_SHOWN_MS)
        this.deps.onChange()
    }
}
