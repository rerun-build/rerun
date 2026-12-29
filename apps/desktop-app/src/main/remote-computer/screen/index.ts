import { desktopCapturer, globalShortcut, nativeImage, powerMonitor, shell, systemPreferences } from 'electron'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DesktopScreenPermission, RemoteScreenEndReason } from '@rerun/contracts'
import { shellPlatform } from '../../identity'
import { ScreenController, ScreenFailure, type ScreenPermissions } from './controller'
import { helperAvailable, ScreenHelper } from './helper'
import { bannerIds, hideOverlay, passThroughIds, showOverlay } from './overlay'

// Screen control on this computer, put together from the controller, the native helper, the system's
// permissions and the overlay. On macOS, Windows and Linux, once the helper ships with the app.

export const STOP_SHORTCUT = 'Control+Alt+Escape'
const JPEG_QUALITY = 75

const SETTINGS_PANES: Record<DesktopScreenPermission, string> = {
    screenRecording: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
}

export const screenSupported = (): boolean => helperAvailable()

// Windows and X11 ask nothing of the app: no permission stands between it and the screen.
export function screenPermissions(): ScreenPermissions {
    if (process.platform !== 'darwin') return { screenRecording: true, accessibility: true }
    return { screenRecording: systemPreferences.getMediaAccessStatus('screen') === 'granted', accessibility: systemPreferences.isTrustedAccessibilityClient(false) }
}

// macOS shows its own prompt the first time, and lists Rerun in System Settings: a capture for Screen
// Recording, the trusted-client question for Accessibility.
export function askScreenPermissions(): void {
    if (process.platform !== 'darwin') return
    const granted = screenPermissions()
    if (!granted.accessibility) systemPreferences.isTrustedAccessibilityClient(true)
    if (!granted.screenRecording) void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {})
}

export async function openScreenPermission(permission: DesktopScreenPermission): Promise<void> {
    await shell.openExternal(SETTINGS_PANES[permission])
}

// One window alone, without its shadow: by the system's own tool on a Mac, by the helper on Windows and
// Linux, which writes its pixels as raw BGRA. Then scaled down to what the coworker's model reads.
async function captureWindow(helper: ScreenHelper, windowId: string, maxWidth: number): Promise<{ jpeg: Buffer; width: number; height: number }> {
    if (!/^\d+$/.test(windowId)) throw new ScreenFailure('invalid', 'Not a window.')
    const dir = await mkdtemp(join(tmpdir(), 'rerun-screen-'))
    try {
        let image: Electron.NativeImage
        if (process.platform !== 'darwin') {
            const file = join(dir, 'window.bgra')
            const { width, height } = (await helper.request('capture', { windowId, path: file })) as { width: number; height: number }
            image = nativeImage.createFromBitmap(await readFile(file), { width, height })
            if (image.isEmpty()) throw new ScreenFailure('internal', 'The window could not be captured.')
        } else {
            const file = join(dir, 'window.png')
            await new Promise<void>((resolve, reject) => execFile('/usr/sbin/screencapture', ['-x', '-o', `-l${windowId}`, '-t', 'png', file], err => (err ? reject(err) : resolve())))
            image = nativeImage.createFromBuffer(await readFile(file))
            if (image.isEmpty()) throw new ScreenFailure('permission', 'Screen Recording is off for Rerun on this Mac.')
        }
        const size = image.getSize()
        const scaled = size.width > maxWidth ? image.resize({ width: maxWidth, quality: 'good' }) : image
        const { width, height } = scaled.getSize()
        return { jpeg: scaled.toJPEG(JPEG_QUALITY), width, height }
    } finally {
        void rm(dir, { recursive: true, force: true })
    }
}

type Hooks = { onEnded(computerId: string, session: string, reason: RemoteScreenEndReason): void; onChange(): void }

let controller: ScreenController | null = null

export function screenController(hooks: Hooks): ScreenController {
    if (controller) return controller
    const helper = new ScreenHelper({ onHuman: kind => controller?.human(kind) })
    // Read with every state the controller asks for, before it shows the overlay.
    let composited = true
    const created = new ScreenController({
        os: shellPlatform(),
        helper: {
            windows: () => helper.windows(),
            request: (cmd, fields) => helper.request(cmd, fields),
            state: async () => {
                const state = await helper.state()
                composited = state.composited !== false
                return state
            },
        },
        permissions: screenPermissions,
        capture: (windowId, maxWidth) => captureWindow(helper, windowId, maxWidth),
        overlay: { show: view => showOverlay(view, composited), hide: hideOverlay, passThroughIds, bannerIds },
        onEnded: hooks.onEnded,
        onChange: hooks.onChange,
        shortcut: {
            register: onPress => {
                try {
                    globalShortcut.register(STOP_SHORTCUT, onPress)
                } catch {
                    // Taken by another app: Stop on the banner and moving the mouse still work.
                }
            },
            unregister: () => globalShortcut.unregister(STOP_SHORTCUT),
        },
    })
    controller = created
    powerMonitor.on('lock-screen', () => created.end('locked'))
    powerMonitor.on('suspend', () => created.end('asleep'))
    return created
}
