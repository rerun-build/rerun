import type { RemoteOs, RemoteScreenWindow } from './remote-computer.js'
import { foldText } from './slug.js'

// What a coworker may press and which window it names on the screen of a linked computer, read the
// same way by the engine and the desktop app.

const MODIFIER_ALIASES: Record<string, 'cmd' | 'ctrl' | 'alt' | 'shift'> = { cmd: 'cmd', command: 'cmd', super: 'cmd', meta: 'cmd', win: 'cmd', ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', shift: 'shift' }

// Keys that leave the chosen window (switch app or Space, quit, hide, open Spotlight or the force
// quit panel) are refused: the coworker may only act inside the window the person said yes to.
const MAC_KEYS_LEAVING_THE_WINDOW = new Set([
    'cmd+tab',
    'cmd+shift+tab',
    'cmd+q',
    'cmd+h',
    'cmd+alt+h',
    'cmd+m',
    'cmd+space',
    'ctrl+space',
    'cmd+alt+escape',
    'cmd+alt+shift+escape',
    'ctrl+left',
    'ctrl+right',
    'ctrl+up',
    'ctrl+down',
    'cmd+ctrl+q',
    'cmd+shift+q',
    'cmd+alt+shift+q',
    'cmd+ctrl+f',
    'cmd+`',
    'cmd+shift+w',
    'ctrl+f2',
    'ctrl+f3',
    'f11',
])

// On Windows, every combo with the Windows key (normalized `cmd`) leaves the window too: the key
// alone, Win+D, Win+Tab, Win+L, Win+arrows, Win+number.
// ctrl+shift+w closes the whole browser window, every tab of the person's; ctrl+shift+q quits Firefox.
const WIN_KEYS_LEAVING_THE_WINDOW = new Set(['alt+tab', 'alt+shift+tab', 'ctrl+alt+tab', 'alt+f4', 'alt+escape', 'alt+shift+escape', 'ctrl+escape', 'ctrl+shift+escape', 'ctrl+alt+delete', 'ctrl+shift+w', 'ctrl+shift+q'])

// On Linux, every combo with the Super key (normalized `cmd`) too, as on Windows: the overview, the lock
// screen, the workspaces. Then what the desktops (GNOME, KDE, Xfce) and the X server keep for themselves:
// switching window or workspace, the window menu, the run box, a terminal, the lock screen, logging out,
// ctrl+alt+backspace that ends the whole session on some, and ctrl+alt+F1 to F12 that switch to a console.
const LINUX_KEYS_LEAVING_THE_WINDOW = new Set([
    'alt+tab',
    'alt+shift+tab',
    'alt+`',
    'ctrl+alt+tab',
    'alt+escape',
    'alt+space',
    'alt+f1',
    'alt+f2',
    'alt+f4',
    'alt+f7',
    'alt+f8',
    'ctrl+escape',
    'ctrl+alt+escape',
    'ctrl+alt+delete',
    'ctrl+alt+backspace',
    'ctrl+alt+l',
    'ctrl+alt+t',
    'ctrl+alt+d',
    ...['left', 'right', 'up', 'down'].flatMap(arrow => [`ctrl+alt+${arrow}`, `ctrl+alt+shift+${arrow}`]),
    ...Array.from({ length: 12 }, (_, index) => `ctrl+alt+f${index + 1}`),
    'ctrl+shift+w',
    'ctrl+shift+q',
])

const LEAVING_BY_OS: Record<RemoteOs, ReadonlySet<string>> = { mac: MAC_KEYS_LEAVING_THE_WINDOW, win: WIN_KEYS_LEAVING_THE_WINDOW, linux: LINUX_KEYS_LEAVING_THE_WINDOW }

const leavesTheWindow = (combo: string, os: RemoteOs): boolean => (os !== 'mac' && (combo === 'cmd' || combo.startsWith('cmd+'))) || LEAVING_BY_OS[os].has(combo)

// The other names the computer's helper accepts for one key (`native/mac/screen-helper.swift`).
const KEY_ALIASES: Record<string, string> = { esc: 'escape', arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', page_up: 'pageup', page_down: 'pagedown', return: 'enter', del: 'delete', forwarddelete: 'delete' }

// The combo a key press names, modifiers first in one order: `Command+Shift+t` → `cmd+shift+t`.
export function normalizeScreenCombo(combo: string): string {
    const parts = combo.split('+').map(part => part.trim().toLowerCase()).filter(Boolean)
    const modifiers = new Set<string>()
    const keys: string[] = []
    for (const part of parts) {
        const modifier = MODIFIER_ALIASES[part]
        if (modifier) modifiers.add(modifier)
        else keys.push(KEY_ALIASES[part] ?? part)
    }
    return [...['cmd', 'ctrl', 'alt', 'shift'].filter(modifier => modifiers.has(modifier)), ...keys].join('+')
}

// The first combo of `keys` (space separated) that would leave the window on that system, null when
// none does.
export function screenKeysLeavingTheWindow(keys: string, os: RemoteOs = 'mac'): string | null {
    return (
        keys
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .find(combo => leavesTheWindow(normalizeScreenCombo(combo), os)) ?? null
    )
}

// Why a key press is refused, in the words the coworker reads. A combo with the Windows or Super key on
// a Windows or Linux computer is mostly a coworker writing cmd as on a Mac.
export function screenKeysRefusal(combo: string, os: RemoteOs, app?: string): string {
    const window = app ? `the ${app} window` : 'the window'
    if (os !== 'mac' && normalizeScreenCombo(combo).split('+').includes('cmd')) return os === 'win' ? `${combo} uses the Windows key, which leaves ${window}: on Windows, shortcuts take ctrl (ctrl+a, ctrl+c).` : `${combo} uses the Super key, which leaves ${window}: on Linux, shortcuts take ctrl (ctrl+a, ctrl+c).`
    return `${combo} would leave ${window}.`
}

const comparable = (value: string) => foldText(value).replace(/\s+/g, ' ').trim()
const APP_SYNONYMS: Record<string, string> = { chrome: 'google chrome', 'google chrome': 'google chrome', vscode: 'code', 'vs code': 'code', 'visual studio code': 'code' }
const appKey = (app: string) => {
    const key = comparable(app)
    return APP_SYNONYMS[key] ?? key
}

// Two names of the same app ("Chrome" and "Google Chrome"), never one app whose name holds the other
// ("Code" and "Xcode").
export const sameScreenApp = (a: string, b: string): boolean => appKey(a) === appKey(b)

// The window a coworker named by its app and, when it gave one, a part of its title: the front-most
// one that matches, one on the desktop on screen first. Null when none is open.
export function findScreenWindow(windows: RemoteScreenWindow[], app: string, title?: string | null): RemoteScreenWindow | null {
    const wantedApp = appKey(app)
    const wantedTitle = title ? comparable(title) : ''
    const exact = windows.filter(window => appKey(window.app) === wantedApp)
    const ofApp = exact.length > 0 ? exact : windows.filter(window => comparable(window.app).includes(comparable(app)))
    const matching = wantedTitle ? ofApp.filter(window => comparable(window.title).includes(wantedTitle)) : ofApp
    return matching.find(window => !window.otherDesktop) ?? matching[0] ?? null
}

// An app as people name it: "Chrome" for "Google Chrome".
export const screenAppName = (app: string): string => (app === 'Google Chrome' ? 'Chrome' : app)

// How a window reads in a sentence: "Chrome · ChatGPT", the app alone when the title says nothing more.
export function screenWindowLabel(window: { app: string; title: string }): string {
    const app = screenAppName(window.app)
    const title = window.title.trim()
    return title && comparable(title) !== comparable(app) ? `${app} · ${title}` : app
}
