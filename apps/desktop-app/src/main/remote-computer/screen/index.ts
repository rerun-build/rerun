import { desktopCapturer, globalShortcut, nativeImage, powerMonitor, shell, systemPreferences } from 'electron'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DesktopScreenPermission, RemoteScreenEndReason } from '@rerun/contracts'
import { ScreenController, ScreenFailure, type ScreenPermissions } from './controller'
import { helperAvailable, ScreenHelper } from './helper'
import { hideOverlay, passThroughIds, showOverlay } from './overlay'

// Screen control on this Mac, put together from the controller, the native helper, the system's
// permissions and the overlay. Only on macOS, and only once the helper ships with the app.

export const STOP_SHORTCUT = 'Control+Alt+Escape'
const JPEG_QUALITY = 75

const SETTINGS_PANES: Record<DesktopScreenPermission, string> = {
    screenRecording: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
}

export const screenSupported = (): boolean => helperAvailable()

export function screenPermissions(): ScreenPermissions {
    if (process.platform !== 'darwin') return { screenRecording: false, accessibility: false }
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

// One window alone, by the system's own tool, without its shadow; then scaled down to what the
// coworker's model reads.
async function captureWindow(windowId: string, maxWidth: number): Promise<{ jpeg: Buffer; width: number; height: number }> {
    if (!/^\d+$/.test(windowId)) throw new ScreenFailure('invalid', 'Not a window.')
    const dir = await mkdtemp(join(tmpdir(), 'rerun-screen-'))
    const file = join(dir, 'window.png')
    try {
        await new Promise<void>((resolve, reject) => execFile('/usr/sbin/screencapture', ['-x', '-o', `-l${windowId}`, '-t', 'png', file], err => (err ? reject(err) : resolve())))
        const image = nativeImage.createFromBuffer(await readFile(file))
        if (image.isEmpty()) throw new ScreenFailure('permission', 'Screen Recording is off for Rerun on this Mac.')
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
    const helper = new ScreenHelper(kind => controller?.human(kind))
    const created = new ScreenController({
        helper,
        permissions: screenPermissions,
        capture: captureWindow,
        overlay: { show: showOverlay, hide: hideOverlay, passThroughIds },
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
