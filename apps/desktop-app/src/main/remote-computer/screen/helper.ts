import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DoubleTapKey } from '@rerun/contracts'
import { NativeHelper } from '../../native-helper'

// The native helper that moves the mouse, types and watches the person: `native/mac/screen-helper.swift`
// on a Mac, the Rust crates `native/win` on Windows and `native/linux` on Linux (X11, and the X11 apps of a
// Wayland session), all speaking the same JSON lines. It runs as a child of the app, so macOS asks Rerun,
// not the helper, for its permissions. On Windows and Linux its points are physical pixels, on Windows
// `elevated` marks a window run as administrator, which it cannot drive, `otherDesktop` one on another
// virtual desktop than the one on screen, and `owner` is the window a dialog belongs to (a file picker,
// which Chromium opens in another process).

export type HelperWindow = { id: string; pid: number; app: string; title: string; x: number; y: number; width: number; height: number; elevated?: boolean; otherDesktop?: boolean; owner?: string }

// `wayland`: a Wayland session, where only the windows of X11 apps are listed. `composited` false: a Linux
// desktop without a compositing manager, where a transparent window is drawn black.
export type HelperState = { locked: boolean; displayAsleep: boolean; accessibility: boolean; wayland?: boolean; composited?: false }

// `key`: Ctrl went down or up, or another key was pressed, while `watchKeys` is on (the double Ctrl of
// Quick ask). `exit`: the helper stopped, asked to or not.
type HelperEvents = { onHuman?: (kind: 'mouse' | 'keyboard') => void; onKey?: (kind: DoubleTapKey) => void; onExit?: () => void }

const KEY_KINDS: readonly DoubleTapKey[] = ['down', 'up', 'other']

const BINARY = process.platform === 'win32' ? 'rerun-screen-helper.exe' : 'rerun-screen-helper'

// Packaged, next to the app's resources; from the sources, where `scripts/build-native.mjs` built it.
function helperPath(): string {
    if (app.isPackaged) return join(process.resourcesPath, BINARY)
    if (process.platform === 'win32') return join(app.getAppPath(), 'native', 'win', 'build', process.arch === 'arm64' ? 'arm64' : 'x64', BINARY)
    if (process.platform === 'linux') return join(app.getAppPath(), 'native', 'linux', 'build', BINARY)
    return join(app.getAppPath(), 'native', 'mac', 'build', BINARY)
}

export const helperAvailable = (): boolean => (process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux') && existsSync(helperPath())

// In a Wayland session the helper reaches only the X11 apps, through XWayland: it hears the keyboard only
// while one of them has it, too seldom for the double Ctrl of Quick ask.
export const waylandSession = (): boolean => process.platform === 'linux' && (!!process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland')

export const helperHearsEveryKey = (): boolean => helperAvailable() && !waylandSession()

export class ScreenHelper {
    private readonly helper: NativeHelper

    constructor(events: HelperEvents) {
        this.helper = new NativeHelper({
            path: helperPath,
            name: 'screen helper',
            onExit: () => events.onExit?.(),
            onEvent: message => {
                if (message.event === 'human') return events.onHuman?.(message.kind === 'keyboard' ? 'keyboard' : 'mouse')
                if (message.event !== 'key') return
                const kind = KEY_KINDS.find(known => known === message.kind)
                if (kind) events.onKey?.(kind)
            },
        })
    }

    request(cmd: string, fields: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
        return this.helper.request(cmd, fields)
    }

    async windows(): Promise<HelperWindow[]> {
        return ((await this.request('windows')).windows as HelperWindow[]) ?? []
    }

    async state(): Promise<HelperState> {
        const answer = await this.request('state')
        return { locked: answer.locked === true, displayAsleep: answer.displayAsleep === true, accessibility: answer.accessibility === true, ...(answer.wayland === true ? { wayland: true } : {}), ...(answer.composited === false ? { composited: false as const } : {}) }
    }

    // Each screen and the notch at its top, as `notch-island-placement` reads them.
    async screens(): Promise<unknown> {
        return (await this.request('screens')).screens
    }

    stop(): void {
        this.helper.stop()
    }
}
