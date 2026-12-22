import { vi } from 'vitest'

type Call = { command: string; args: string[]; input?: string; display?: string; signalled: boolean }

const state = vi.hoisted(() => ({
    calls: [] as Call[],
    geometry: '1920 1080\n',
    pointerWindow: '4194305',
    windowName: 'Chromium',
    windowNameFails: false,
    failing: null as string | null,
    png: Buffer.alloc(0),
    display: ':42',
    keymap: '',
    xmodmapFails: false,
    bindingFails: false,
    reloadFails: false,
}))

const DUMPED_KEYMAP = 'xkb_keymap { xkb_keycodes { include "evdev" }; };\n'

// A keymap the way `xmodmap -pke` prints it: two keys in use, the others free, the first three kept in reserve.
const FRESH_KEYMAP = ['keycode  38 = a A a A', 'keycode  39 = s S s S', 'keycode 247 =', 'keycode 248 =', 'keycode 249 =', 'keycode 250 =', 'keycode 251 =', 'keycode 252 = ', 'keycode 253 ='].join('\n')

const keysymValue = (name: string): number => {
    const unicode = /^U([0-9A-F]+)$/.exec(name)
    if (!unicode) return name.codePointAt(0)!
    const codePoint = parseInt(unicode[1]!, 16)
    return codePoint < 0x100 ? codePoint : 0x1000000 + codePoint
}

// The same keymap the way `xmodmap -pk` prints it, keysyms in hex.
const printedKeymap = (): string =>
    state.keymap
        .split('\n')
        .map(line => {
            const [, keycode, names] = /^keycode\s+(\d+)\s*=(.*)$/.exec(line)!
            const symbols = names!.trim().split(/\s+/).filter(Boolean)
            return `    ${keycode!.padStart(3)}    \t${symbols.map(name => `0x${keysymValue(name).toString(16).padStart(4, '0')} (${name})\t`).join('')}`
        })
        .join('\n')

const emptyKeys = (): number[] => [...state.keymap.matchAll(/^keycode\s+(\d+)\s*=\s*$/gm)].map(([, keycode]) => Number(keycode))

// What `xmodmap -e "keycode N = …"` does to the screen's keymap: XKB copies the levels into its second group.
function bindOnScreen(args: string[]): void {
    for (const expression of args.filter((_, i) => args[i - 1] === '-e')) {
        const [, keycode, symbols] = /^keycode (\d+) =(.*)$/.exec(expression)!
        state.keymap = state.keymap.replace(new RegExp(`^keycode\\s+${keycode}\\s*=.*$`, 'm'), `${expression}${symbols}`)
    }
}

vi.mock('node:child_process', () => ({
    execFile: (command: string, args: string[], options: { env: Record<string, string>; signal?: AbortSignal }, done: (err: Error | null, stdout: Buffer) => void) => {
        const call: Call = { command, args, display: options.env.DISPLAY, signalled: !!options.signal }
        state.calls.push(call)
        const answer = () => {
            if (command === 'maim') return done(null, state.png)
            if (command === 'xmodmap') {
                if (state.xmodmapFails) return done(new Error('spawn xmodmap ENOENT'), Buffer.alloc(0))
                if (args[0] === '-pk') return done(null, Buffer.from(`There are 7 KeySyms per KeyCode; KeyCodes range from 8 to 255.\n\n    KeyCode\tKeysym (Keysym)\t...\n    Value  \tValue   (Name) \t...\n\n${printedKeymap()}\n`))
                if (state.bindingFails) return done(new Error('xmodmap: bad keysym'), Buffer.alloc(0))
                bindOnScreen(args)
                return done(null, Buffer.alloc(0))
            }
            if (command === 'xkbcomp') {
                if (state.reloadFails) return done(new Error('spawn xkbcomp ENOENT'), Buffer.alloc(0))
                return done(null, Buffer.from(args[0] === '-xkb' ? DUMPED_KEYMAP : ''))
            }
            if (state.failing === args[0]) return done(new Error(`${args[0]} failed`), Buffer.alloc(0))
            if (args[0] === 'getdisplaygeometry') return done(null, Buffer.from(state.geometry))
            if (args[0] === 'getmouselocation') return done(null, Buffer.from(`X=10\nY=20\nSCREEN=0\n${state.pointerWindow ? `WINDOW=${state.pointerWindow}\n` : ''}`))
            if (args[0] === 'getwindowname') return state.windowNameFails ? done(new Error('no name'), Buffer.alloc(0)) : done(null, Buffer.from(`${state.windowName}\n`))
            done(null, Buffer.alloc(0))
        }
        queueMicrotask(answer)
        return {
            stdin: {
                end: (input: string) => {
                    call.input = input
                },
            },
        }
    },
}))

vi.mock('./session.js', () => ({
    SCREEN_CAPTURE_BINARY: 'maim',
    ensureDesktop: async () => ({ display: state.display, vncPort: 5942 }),
    desktopEnv: (display: string) => ({ DISPLAY: display }),
}))

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { default: sharp } = await import('sharp')
const { ControlRefusal, captureScreen, click, controlScreen, drag, keyCombos, movePointer, pressKeys, scroll, typeText } = await import('./control.js')

const xdotoolCalls = () => state.calls.filter(call => call.command === 'xdotool').map(call => call.args.join(' '))
const acted = () => xdotoolCalls().filter(line => !line.startsWith('getdisplaygeometry'))

beforeAll(async () => {
    state.png = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#224466' } })
        .png()
        .toBuffer()
})

beforeEach(() => {
    state.calls.length = 0
    state.geometry = '1920 1080\n'
    state.pointerWindow = '4194305'
    state.windowName = 'Chromium'
    state.windowNameFails = false
    state.failing = null
    state.display = ':42'
    state.keymap = FRESH_KEYMAP
    state.xmodmapFails = false
    state.bindingFails = false
    state.reloadFails = false
})

describe('controlScreen', () => {
    it('reads the size of the agent screen and how far the picture it sends is scaled down', async () => {
        const control = await controlScreen('a1')
        expect(control).toMatchObject({ width: 1920, height: 1080, scale: 1.5, env: { DISPLAY: ':42' } })
    })

    it('never scales a small screen up', async () => {
        state.geometry = '1024 600\n'
        expect((await controlScreen('a1')).scale).toBe(1)
    })

    it('follows the tighter side of a screen that is not 16:9', async () => {
        state.geometry = '1280 1440\n'
        expect((await controlScreen('a1')).scale).toBe(2)
    })

    it('gives up on a screen that does not say how big it is', async () => {
        state.geometry = '\n'
        await expect(controlScreen('a1')).rejects.toThrow('did not report its size')
    })
})

describe('captureScreen', () => {
    it('sends back a JPEG of the screen at the size the agent points in', async () => {
        const control = await controlScreen('a1')
        const shot = await captureScreen(control)
        expect(state.calls.at(-1)).toMatchObject({ command: 'maim', display: ':42' })
        expect(shot).toMatchObject({ mediaType: 'image/jpeg', width: 1280, height: 720 })
        expect(await sharp(shot.image).metadata()).toMatchObject({ format: 'jpeg', width: 1280, height: 720 })
    })

    it('also reads the screen small and grey, without the bar its clock lives in', async () => {
        const plain = state.png
        const control = await controlScreen('a1')
        const { view } = await captureScreen(control)
        expect(view).toHaveLength(320 * 180)
        const bar = await sharp({ create: { width: 1920, height: 32, channels: 3, background: '#ffffff' } }).png().toBuffer()
        state.png = await sharp(plain).composite([{ input: bar, left: 0, top: 0 }]).png().toBuffer()
        expect((await captureScreen(control)).view.equals(view)).toBe(true)
        state.png = await sharp(plain).composite([{ input: bar, left: 0, top: 500 }]).png().toBuffer()
        expect((await captureScreen(control)).view.equals(view)).toBe(false)
        state.png = plain
    })
})

describe('pointer', () => {
    it('moves to where the agent pointed, scaled back to the real screen', async () => {
        await movePointer(await controlScreen('a1'), [100, 200])
        expect(acted()).toEqual(['mousemove --sync 150 300'])
    })

    it('keeps a point outside the picture on the screen', async () => {
        await movePointer(await controlScreen('a1'), [-5, 5000])
        expect(acted()).toEqual(['mousemove --sync 0 1079'])
    })

    it('clicks with the left button once it knows what is under the pointer', async () => {
        await click(await controlScreen('a1'), [10, 10])
        expect(acted()).toEqual(['mousemove --sync 15 15', 'getmouselocation --shell', 'getwindowname 4194305', 'click 1'])
    })

    it('right-clicks and double-clicks', async () => {
        const control = await controlScreen('a1')
        await click(control, [10, 10], { button: 'right' })
        await click(control, [10, 10], { double: true })
        expect(acted().filter(line => line.startsWith('click'))).toEqual(['click 3', 'click --repeat 2 --delay 80 1'])
    })

    it.each(['rerun-dock', 'rerun-bar'])('refuses to click the %s, which belongs to the person', async name => {
        state.windowName = name
        await expect(click(await controlScreen('a1'), [640, 700])).rejects.toBeInstanceOf(ControlRefusal)
        expect(acted().some(line => line.startsWith('click'))).toBe(false)
    })

    it('clicks the bare desktop, and a window that has no name', async () => {
        const control = await controlScreen('a1')
        state.pointerWindow = ''
        await click(control, [10, 10])
        state.pointerWindow = '77'
        state.windowNameFails = true
        await click(control, [10, 10])
        expect(acted().filter(line => line === 'click 1')).toHaveLength(2)
    })

    it('drags with the button held from one point to the other', async () => {
        await drag(await controlScreen('a1'), [10, 10], [110, 60])
        expect(acted()).toEqual(['mousemove --sync 15 15', 'getmouselocation --shell', 'getwindowname 4194305', 'mousedown 1', 'mousemove --sync 165 90', 'mouseup 1'])
    })

    it('lets go of the button when a drag breaks halfway, without waiting on the run that was stopped', async () => {
        const control = await controlScreen('a1', new AbortController().signal)
        state.failing = 'mousedown'
        await expect(drag(control, [10, 10], [110, 60])).rejects.toThrow('mousedown failed')
        const release = state.calls.at(-1)!
        expect(release.args).toEqual(['mouseup', '1'])
        expect(release.signalled).toBe(false)
        expect(state.calls.find(call => call.args[0] === 'mousedown')!.signalled).toBe(true)
    })

    it('scrolls by notches in each direction', async () => {
        const control = await controlScreen('a1')
        await scroll(control, [10, 10], 'down', 3)
        await scroll(control, [10, 10], 'up', 1)
        await scroll(control, [10, 10], 'left', 2)
        await scroll(control, [10, 10], 'right', 2)
        expect(acted().filter(line => line.startsWith('click'))).toEqual(['click --repeat 3 5', 'click --repeat 1 4', 'click --repeat 2 6', 'click --repeat 2 7'])
    })
})

describe('keyboard', () => {
    it('types through stdin, so a word that names an xdotool command is only ever text', async () => {
        await typeText(await controlScreen('a1'), 'exec rm -rf /')
        const typed = state.calls.at(-1)!
        expect(typed.args).toEqual(['type', '--delay', '12', '--file', '-'])
        expect(typed.input).toBe('exec rm -rf /')
    })

    describe('characters the keymap lacks', () => {
        let screens = 0
        const onFreshScreen = () => {
            state.display = `:${100 + ++screens}`
            return controlScreen('a1')
        }
        const xmodmapCalls = () => state.calls.filter(call => call.command === 'xmodmap').map(call => call.args.join(' '))
        const typed = () => state.calls.filter(call => call.command === 'xdotool' && call.args[0] === 'type').map(call => call.input)

        it('gives each one a key of its own, the same keysym on both levels, before typing the text whole', async () => {
            await typeText(await onFreshScreen(), 'Größe Äpfel')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 250 = U00F6 U00F6 -e keycode 251 = U00DF U00DF -e keycode 252 = U00C4 U00C4'])
            expect(state.calls.findIndex(call => call.command === 'xdotool' && call.args[0] === 'type')).toBeGreaterThan(state.calls.findLastIndex(call => call.command === 'xkbcomp'))
            expect(typed()).toEqual(['Größe Äpfel'])
        })

        it('loads the keymap again as it stands once keys are bound, so every app reads the new keys', async () => {
            await typeText(await onFreshScreen(), 'Größe')
            const commands = state.calls.map(call => call.command).filter(command => command !== 'xdotool')
            expect(commands).toEqual(['xmodmap', 'xmodmap', 'xkbcomp', 'xkbcomp'])
            const [dump, load] = state.calls.filter(call => call.command === 'xkbcomp')
            expect(dump!.args).toEqual(['-xkb', dump!.display, '-'])
            expect(load!.args).toEqual(['-w', '0', '-', dump!.display])
            expect(load!.input).toBe(DUMPED_KEYMAP)
        })

        it('types the rest the old way when the keymap cannot be loaded again', async () => {
            state.reloadFails = true
            await typeText(await onFreshScreen(), 'äöüß ñé')
            expect(typed()).toEqual(['äöüß ñé'])
        })

        it('loads nothing again when every character already has its key', async () => {
            const control = await onFreshScreen()
            await typeText(control, 'Grüße')
            state.calls.length = 0
            await typeText(control, 'Süß')
            expect(state.calls.some(call => call.command === 'xkbcomp')).toBe(false)
        })

        it('binds a character once per screen', async () => {
            const control = await onFreshScreen()
            await typeText(control, 'Grüße')
            state.calls.length = 0
            await typeText(control, 'Süß')
            expect(xmodmapCalls()).toEqual(['-pk'])
            expect(typed()).toEqual(['Süß'])
        })

        it('leaves the keymap alone for plain ASCII', async () => {
            await typeText(await onFreshScreen(), 'Hello, world\n\tbye')
            expect(xmodmapCalls()).toEqual([])
        })

        it('binds again a key the screen lost when it restarted', async () => {
            const control = await onFreshScreen()
            await typeText(control, 'é')
            state.keymap = FRESH_KEYMAP
            state.calls.length = 0
            await typeText(control, 'é')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 250 = U00E9 U00E9'])
        })

        it('takes back the oldest key the text does not need once every key is in use', async () => {
            const control = await onFreshScreen()
            await typeText(control, 'äöüß')
            state.calls.length = 0
            await typeText(control, 'ßñ')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 250 = U00F1 U00F1'])
        })

        it('types in pieces when the text needs more keys than the screen has', async () => {
            await typeText(await onFreshScreen(), 'äöüß ñé')
            expect(xmodmapCalls()).toEqual([
                '-pk',
                '-e keycode 250 = U00E4 U00E4 -e keycode 251 = U00F6 U00F6 -e keycode 252 = U00FC U00FC -e keycode 253 = U00DF U00DF',
                '-e keycode 250 = U00F1 U00F1 -e keycode 251 = U00E9 U00E9',
            ])
            expect(typed()).toEqual(['äöüß ', 'ñé'])
            expect(emptyKeys()).toEqual([247, 248, 249])
        })

        it('types the old way on a screen without a free key', async () => {
            state.keymap = 'keycode  38 = a A a A'
            await typeText(await onFreshScreen(), 'Grüße')
            expect(xmodmapCalls()).toEqual(['-pk'])
            expect(typed()).toEqual(['Grüße'])
        })

        it('leaves the last free keys to xdotool and to the person at the screen', async () => {
            state.keymap = ['keycode  38 = a A a A', 'keycode 250 =', 'keycode 251 =', 'keycode 252 ='].join('\n')
            await typeText(await onFreshScreen(), 'Grüße')
            expect(xmodmapCalls()).toEqual(['-pk'])
            expect(typed()).toEqual(['Grüße'])
        })

        it('reads what a key holds after a binding stopped halfway, instead of what it was meant to hold', async () => {
            const control = await onFreshScreen()
            await typeText(control, 'äöüß')
            const stop = new AbortController()
            state.bindingFails = true
            stop.abort()
            await expect(typeText({ ...control, signal: stop.signal }, 'ñ')).rejects.toThrow()
            state.bindingFails = false
            state.calls.length = 0
            await typeText(control, 'ñä')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 251 = U00F1 U00F1'])
            expect(typed()).toEqual(['ñä'])
        })

        it('still types the text when xmodmap is missing', async () => {
            state.xmodmapFails = true
            await typeText(await onFreshScreen(), 'Grüße')
            expect(typed()).toEqual(['Grüße'])
        })

        it('types the rest of the text when a binding fails, and binds afresh on the next call', async () => {
            const control = await onFreshScreen()
            state.bindingFails = true
            await typeText(control, 'äöüß ñé')
            expect(typed()).toEqual(['äöüß ñé'])
            state.bindingFails = false
            state.calls.length = 0
            await typeText(control, 'ä')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 250 = U00E4 U00E4'])
        })

        it('names characters past the first plane by their full code point', async () => {
            await typeText(await onFreshScreen(), '😀')
            expect(xmodmapCalls()).toEqual(['-pk', '-e keycode 250 = U1F600 U1F600'])
        })
    })

    it('presses each combo in a call of its own, under the names xdotool knows', async () => {
        await pressKeys(await controlScreen('a1'), 'ctrl+a Enter cmd+shift+T F5 Page_Down')
        expect(acted()).toEqual(['key -- ctrl+a', 'key -- Return', 'key -- super+shift+T', 'key -- F5', 'key -- Page_Down'])
    })

    it('refuses what is not a key before pressing anything', async () => {
        const control = await controlScreen('a1')
        await expect(pressKeys(control, 'ctrl+a --window')).rejects.toBeInstanceOf(ControlRefusal)
        await expect(pressKeys(control, '   ')).rejects.toBeInstanceOf(ControlRefusal)
        expect(acted()).toEqual([])
        expect(() => keyCombos('a;b')).toThrow(ControlRefusal)
    })

    it('releases a combo whose press broke, so no modifier stays down', async () => {
        const control = await controlScreen('a1')
        state.failing = 'key'
        await expect(pressKeys(control, 'ctrl+c')).rejects.toThrow('key failed')
        expect(acted()).toEqual(['key -- ctrl+c', 'keyup -- ctrl+c'])
    })
})
