import { execFile } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { logger } from '../lib/logger.js'
import { BAR_HEIGHT, BAR_WINDOW_NAME, DOCK_WINDOW_NAME } from './panels.js'
import { SCREEN_CAPTURE_BINARY, desktopEnv, ensureDesktop } from './session.js'

// Past this size a model scales the picture down itself and its coordinates stop matching ours.
const VIEW_MAX_WIDTH = 1280
const VIEW_MAX_HEIGHT = 720
const JPEG_QUALITY = 75
const COMPARED_WIDTH = 320
const COMPARED_HEIGHT = 180
const CAPTURE_MAX_BYTES = 64 * 1024 * 1024
const TYPE_DELAY_MS = '12'
const KEYMAP_SETTLE_MS = 50
// Left empty for xdotool's scratch key and for the characters a person types through VNC.
const RESERVED_KEYS = 3
const DOUBLE_CLICK_DELAY_MS = '80'
const PANEL_WINDOW_NAMES = new Set([DOCK_WINDOW_NAME, BAR_WINDOW_NAME])
const BUTTONS = { left: '1', right: '3' } as const
const SCROLL_BUTTONS = { up: '4', down: '5', left: '6', right: '7' } as const
const KEY_COMBO = /^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*$/
const FUNCTION_KEY = /^f\d{1,2}$/
const KEY_ALIASES: Record<string, string> = {
    enter: 'Return',
    return: 'Return',
    esc: 'Escape',
    escape: 'Escape',
    backspace: 'BackSpace',
    delete: 'Delete',
    del: 'Delete',
    tab: 'Tab',
    space: 'space',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    arrowup: 'Up',
    arrowdown: 'Down',
    arrowleft: 'Left',
    arrowright: 'Right',
    pageup: 'Page_Up',
    page_up: 'Page_Up',
    pagedown: 'Page_Down',
    page_down: 'Page_Down',
    home: 'Home',
    end: 'End',
    insert: 'Insert',
    ctrl: 'ctrl',
    control: 'ctrl',
    alt: 'alt',
    option: 'alt',
    shift: 'shift',
    super: 'super',
    cmd: 'super',
    command: 'super',
    meta: 'super',
    win: 'super',
}

export type ViewPoint = readonly [number, number]
export type MouseButton = keyof typeof BUTTONS
export type ScrollDirection = keyof typeof SCROLL_BUTTONS
// `view` is what tells one screen from another: small, grey, without the bar whose clock always moves.
export type Screenshot = { image: Buffer; mediaType: 'image/jpeg'; width: number; height: number; view: Buffer }

// The agent points at what it saw, which is the capture, not the screen: `scale` is the way back.
export type ScreenControl = { env: NodeJS.ProcessEnv; width: number; height: number; scale: number; signal?: AbortSignal }

// Something the agent may not do on its screen, as opposed to something that broke.
export class ControlRefusal extends Error {}

type RunOptions = { signal?: AbortSignal; input?: string }

function run(command: string, args: string[], env: NodeJS.ProcessEnv, { signal, input }: RunOptions = {}): Promise<Buffer> {
    return new Promise((done, failed) => {
        const child = execFile(command, args, { env, signal, encoding: 'buffer', maxBuffer: CAPTURE_MAX_BYTES }, (err, stdout) => (err ? failed(err) : done(stdout)))
        if (input !== undefined) child.stdin?.end(input)
    })
}

const xdotool = (control: ScreenControl, args: string[], options: RunOptions = {}): Promise<Buffer> => run('xdotool', args, control.env, { signal: control.signal, ...options })

export async function controlScreen(agentId: string, signal?: AbortSignal): Promise<ScreenControl> {
    const { display } = await ensureDesktop(agentId)
    const env = desktopEnv(display)
    const [width = 0, height = 0] = (await run('xdotool', ['getdisplaygeometry'], env, { signal })).toString().trim().split(/\s+/).map(Number)
    if (!width || !height) throw new Error('The screen did not report its size.')
    return { env, width, height, scale: Math.max(1, width / VIEW_MAX_WIDTH, height / VIEW_MAX_HEIGHT), signal }
}

export async function captureScreen(control: ScreenControl): Promise<Screenshot> {
    const png = await run(SCREEN_CAPTURE_BINARY, ['--format', 'png'], control.env, { signal: control.signal })
    const { default: sharp } = await import('sharp')
    const width = Math.round(control.width / control.scale)
    const height = Math.round(control.height / control.scale)
    const image = await sharp(png).resize(width, height, { fit: 'fill' }).jpeg({ quality: JPEG_QUALITY }).toBuffer()
    const view = await sharp(png)
        .extract({ left: 0, top: BAR_HEIGHT, width: control.width, height: control.height - BAR_HEIGHT })
        .resize(COMPARED_WIDTH, COMPARED_HEIGHT, { fit: 'fill' })
        .greyscale()
        .raw()
        .toBuffer()
    return { image, mediaType: 'image/jpeg', width, height, view }
}

// The small grey picture the screen budget compares, for a capture taken elsewhere (a window of a
// linked computer).
export async function comparableView(image: Buffer): Promise<Buffer> {
    const { default: sharp } = await import('sharp')
    return sharp(image).resize(COMPARED_WIDTH, COMPARED_HEIGHT, { fit: 'fill' }).greyscale().raw().toBuffer()
}

function onScreen(control: ScreenControl, [x, y]: ViewPoint): [string, string] {
    const clamp = (value: number, size: number) => String(Math.min(size - 1, Math.max(0, Math.round(value * control.scale))))
    return [clamp(x, control.width), clamp(y, control.height)]
}

// The dock opens the terminal and the files whatever the agent's own switches say, so it is the
// person's to click.
async function refusePanel(control: ScreenControl): Promise<void> {
    const location = (await xdotool(control, ['getmouselocation', '--shell'])).toString()
    const window = /^WINDOW=(\d+)$/m.exec(location)?.[1]
    if (!window) return
    const name = await xdotool(control, ['getwindowname', window]).then(
        out => out.toString().trim(),
        () => '',
    )
    if (PANEL_WINDOW_NAMES.has(name)) throw new ControlRefusal('The dock and the top bar are not yours to click. Open an app with computer_open_app instead.')
}

export async function movePointer(control: ScreenControl, point: ViewPoint): Promise<void> {
    await xdotool(control, ['mousemove', '--sync', ...onScreen(control, point)])
}

export async function click(control: ScreenControl, point: ViewPoint, { button = 'left', double = false }: { button?: MouseButton; double?: boolean } = {}): Promise<void> {
    await movePointer(control, point)
    await refusePanel(control)
    await xdotool(control, ['click', ...(double ? ['--repeat', '2', '--delay', DOUBLE_CLICK_DELAY_MS] : []), BUTTONS[button]])
}

export async function drag(control: ScreenControl, from: ViewPoint, to: ViewPoint): Promise<void> {
    await movePointer(control, from)
    await refusePanel(control)
    try {
        await xdotool(control, ['mousedown', BUTTONS.left])
        await movePointer(control, to)
    } finally {
        // Without the run's signal: a stop in the middle of a drag must still let go of the button.
        await run('xdotool', ['mouseup', BUTTONS.left], control.env).catch(() => {})
    }
}

export async function scroll(control: ScreenControl, point: ViewPoint, direction: ScrollDirection, amount: number): Promise<void> {
    await movePointer(control, point)
    await refusePanel(control)
    await xdotool(control, ['click', '--repeat', String(amount), SCROLL_BUTTONS[direction]])
}

// The keycodes the engine gave characters on each screen, oldest first, so the oldest is the one taken
// back. What each one holds is read from the screen's keymap, never remembered.
const keysOfScreens = new Map<string, Set<number>>()
const screensWithoutXmodmap = new Set<string>()

const outsideKeymap = (char: string): boolean => char.codePointAt(0)! > 0x9f
const keysymOf = (char: string): string => `U${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`
// What xmodmap makes of `Uxxxx`: Latin-1 keeps its own value, the rest of Unicode sits above 0x1000000.
const charOfKeysym = (keysym: number): string => String.fromCodePoint(keysym >= 0x1000000 ? keysym - 0x1000000 : keysym)
const charsOutsideKeymap = (text: string): string[] => [...new Set(Array.from(text))].filter(outsideKeymap)

// The text is still typed, the old way. Only the exit code is logged: the command line and xmodmap's
// stderr name the characters typed, which may be a coworker's secret.
function keymapFailed(control: ScreenControl, err: unknown): void {
    if (control.signal?.aborted) throw err
    const screen = control.env.DISPLAY ?? ''
    const code = (err as { code?: unknown }).code
    if (!screensWithoutXmodmap.has(screen)) logger.warn({ code, screen }, 'characters outside the keymap are typed without keys of their own')
    screensWithoutXmodmap.add(screen)
}

// The screen's keys as `xmodmap -pk` prints them ("    250    \t0x00e4 (adiaeresis)\t0x00e4 (adiaeresis)\t",
// an empty key is its number alone), or null without xmodmap.
type ScreenKeys = { free: number[]; own: Map<string, number>; given: Set<number> }

async function screenKeys(control: ScreenControl): Promise<ScreenKeys | null> {
    const screen = control.env.DISPLAY ?? ''
    let keymap: string
    try {
        keymap = (await run('xmodmap', ['-pk'], control.env, { signal: control.signal })).toString()
    } catch (err) {
        keymapFailed(control, err)
        return null
    }
    const keysyms = new Map<number, number[]>()
    for (const line of keymap.split('\n')) {
        const match = /^\s*(\d+)[^\S\t]*\t(.*)$/.exec(line)
        if (match) keysyms.set(Number(match[1]), [...match[2]!.matchAll(/0x([0-9a-f]+) \(/gi)].map(([, hex]) => parseInt(hex!, 16)))
    }
    const given = keysOfScreens.get(screen) ?? new Set<number>()
    keysOfScreens.set(screen, given)
    const own = new Map<string, number>()
    // XKB copies the two levels bound into its second group, so a key given holds one keysym two or four
    // times. One that no longer does was emptied by a restart of the screen, or never got the binding that failed.
    for (const keycode of given) {
        const symbols = keysyms.get(keycode) ?? []
        if (symbols.length >= 2 && symbols.every(keysym => keysym === symbols[0])) own.set(charOfKeysym(symbols[0]!), keycode)
        else given.delete(keycode)
    }
    const empty = [...keysyms].filter(([, symbols]) => !symbols.length).map(([keycode]) => keycode)
    return { free: empty.slice(RESERVED_KEYS), own, given }
}

// Pieces that each need no more keys than the screen has, so none falls back to xdotool's scratch key.
function piecesFor(text: string, keys: number): string[] {
    const pieces: string[] = []
    let piece = ''
    let needs = new Set<string>()
    for (const char of text) {
        if (outsideKeymap(char) && !needs.has(char)) {
            if (needs.size === keys) {
                pieces.push(piece)
                piece = ''
                needs = new Set()
            }
            needs.add(char)
        }
        piece += char
    }
    return piece ? [...pieces, piece] : pieces
}

// Chromium on the Xvfb of Debian 13 never reads a change xmodmap makes once it has handled a key: it
// only reloads its keymap when a whole new one is loaded. So the keymap is loaded again, as it stands.
// xkbcomp comes with Xvfb.
async function reloadKeymap(control: ScreenControl): Promise<void> {
    const display = control.env.DISPLAY ?? ''
    const keymap = (await run('xkbcomp', ['-xkb', display, '-'], control.env, { signal: control.signal })).toString()
    await run('xkbcomp', ['-w', '0', '-', display], control.env, { signal: control.signal, input: keymap })
}

async function bindKeys(control: ScreenControl, { free, own, given }: ScreenKeys, chars: string[]): Promise<boolean> {
    const takenBack = [...own].filter(([char]) => !chars.includes(char))
    const bindings: string[] = []
    // A piece never needs more keys than the free ones plus those it can take back.
    for (const char of chars.filter(char => !own.has(char))) {
        let keycode = free.shift()
        if (keycode === undefined) {
            const [oldChar, oldKeycode] = takenBack.shift()!
            own.delete(oldChar)
            keycode = oldKeycode
        }
        own.set(char, keycode)
        given.delete(keycode)
        given.add(keycode)
        bindings.push('-e', `keycode ${keycode} = ${keysymOf(char)} ${keysymOf(char)}`)
    }
    if (!bindings.length) return true
    try {
        await run('xmodmap', bindings, control.env, { signal: control.signal })
        await reloadKeymap(control)
    } catch (err) {
        keymapFailed(control, err)
        return false
    }
    // The apps on the screen read the new keymap when its notice reaches them, not when xmodmap returns.
    await sleep(KEYMAP_SETTLE_MS, undefined, { signal: control.signal })
    return true
}

const typeOnScreen = (control: ScreenControl, text: string): Promise<Buffer> => xdotool(control, ['type', '--delay', TYPE_DELAY_MS, '--file', '-'], { input: text })

// Through stdin: an argument that happens to be the name of an xdotool command would be run as one.
// xdotool types a character the keymap lacks on a scratch key it unbinds right after: Chromium may read
// the key once it is unbound and drop the character, and a key with one keysym reads lowercase without
// Shift, so Ä came out ä (RER-1594). Each such character gets a key of its own, the same keysym on both
// levels, bound before typing and kept. Without xmodmap or a free key, the text is typed the old way.
export async function typeText(control: ScreenControl, text: string): Promise<void> {
    const keys = charsOutsideKeymap(text).length ? await screenKeys(control) : null
    const capacity = keys ? keys.free.length + keys.own.size : 0
    if (!keys || !capacity) {
        await typeOnScreen(control, text)
        return
    }
    const pieces = piecesFor(text, capacity)
    for (const [index, piece] of pieces.entries()) {
        if (!(await bindKeys(control, keys, charsOutsideKeymap(piece)))) {
            await typeOnScreen(control, pieces.slice(index).join(''))
            return
        }
        await typeOnScreen(control, piece)
    }
}

function keyName(part: string): string {
    const lower = part.toLowerCase()
    if (FUNCTION_KEY.test(lower)) return lower.toUpperCase()
    return KEY_ALIASES[lower] ?? part
}

export function keyCombos(keys: string): string[] {
    const combos = keys.trim().split(/\s+/).filter(Boolean)
    if (combos.length === 0) throw new ControlRefusal('Name the key to press, for example "Return" or "ctrl+a".')
    return combos.map(combo => {
        if (!KEY_COMBO.test(combo)) throw new ControlRefusal(`"${combo}" is not a key. Name keys like "Return", "Escape", "ctrl+a" or "shift+Tab".`)
        return combo.split('+').map(keyName).join('+')
    })
}

// One combo per call, for the same reason the text goes through stdin.
export async function pressKeys(control: ScreenControl, keys: string): Promise<void> {
    for (const combo of keyCombos(keys)) {
        try {
            await xdotool(control, ['key', '--', combo])
        } catch (err) {
            await run('xdotool', ['keyup', '--', combo], control.env).catch(() => {})
            throw err
        }
    }
}
