import { describe, expect, it } from 'vitest'
import { activeScreenGrants, computerCardFacts, screenGrantUntil, REMOTE_MAX_TEXT_FRAME_BYTES, REMOTE_PROTOCOL_MAX, remoteCapabilitiesFor, findScreenWindow, normalizeScreenCombo, sameScreenApp, screenKeysLeavingTheWindow, screenKeysRefusal, screenWindowLabel, negotiateRemoteProtocol, toolActivityOf, toolLabelOf, parseRemoteFrame, remoteHandleFromName, remoteHelloSchema, REMOTE_HANDLE_PATTERN } from '@rerun/contracts'

describe('the remote computer protocol', () => {
    it('agrees on the highest version both ends speak, and on none when their ranges do not meet', () => {
        expect(negotiateRemoteProtocol({ min: 1, max: 1 }, { min: 1, max: 1 })).toBe(1)
        expect(negotiateRemoteProtocol({ min: 1, max: 4 }, { min: 2, max: 3 })).toBe(3)
        expect(negotiateRemoteProtocol({ min: 1, max: 2 }, { min: 3, max: 5 })).toBeNull()
        expect(negotiateRemoteProtocol({ min: 6, max: 9 }, { min: 3, max: 5 })).toBeNull()
        expect(negotiateRemoteProtocol({ min: 1, max: 9 })).toBe(REMOTE_PROTOCOL_MAX)
        expect(negotiateRemoteProtocol({ min: 1, max: 1 })).toBe(1)
    })

    it('names in a hello only the capabilities every engine reads, and the later ones to an engine that speaks their version', () => {
        expect(remoteCapabilitiesFor(['shell', 'mcp', 'screen'], 1)).toEqual(['shell', 'screen'])
        expect(remoteCapabilitiesFor(['shell', 'mcp', 'screen'], 2)).toEqual(['shell', 'mcp', 'screen'])
    })

    it('reads a frame only when it is JSON, of the shape asked, and not too big', () => {
        const hello = { type: 'hello', protocol: { min: 1, max: 1 }, app: { version: '1' }, capabilities: ['shell'], facts: { hostname: 'h', os: 'win', osVersion: '11', arch: 'x64', shell: 'powershell', homeDir: 'C:\\Users\\a', workDir: 'C:\\Users\\a\\Rerun' } }
        expect(parseRemoteFrame(remoteHelloSchema, JSON.stringify(hello))).toMatchObject({ paused: false, facts: { os: 'win' } })
        expect(parseRemoteFrame(remoteHelloSchema, '{')).toBeNull()
        expect(parseRemoteFrame(remoteHelloSchema, JSON.stringify({ ...hello, capabilities: ['teleport'] }))).toBeNull()
        expect(parseRemoteFrame(remoteHelloSchema, JSON.stringify({ ...hello, pad: 'x'.repeat(REMOTE_MAX_TEXT_FRAME_BYTES) }))).toBeNull()
        expect(parseRemoteFrame(remoteHelloSchema, JSON.stringify({ ...hello, pad: 'é'.repeat(REMOTE_MAX_TEXT_FRAME_BYTES / 2) }))).toBeNull()
    })

    it('turns a name into a handle that can be typed after #', () => {
        expect(remoteHandleFromName('Studio PC')).toBe('studio-pc')
        expect(remoteHandleFromName("Claire's MacBook Pro")).toBe('claire-s-macbook-pro')
        expect(remoteHandleFromName('Montage été')).toBe('montage-ete')
        expect(remoteHandleFromName('---')).toBe('')
        expect(remoteHandleFromName('电脑')).toBe('')
        const long = remoteHandleFromName('a very long computer name that goes on and on and on')
        expect(long.length).toBeLessThanOrEqual(32)
        expect(long).toMatch(REMOTE_HANDLE_PATTERN)
        expect(remoteHandleFromName('abcdefghijklmnopqrstuvwxyz abcdef-ghi')).toMatch(REMOTE_HANDLE_PATTERN)
    })
})

describe('the steps of a linked computer in the chat', () => {
    const t = (key: string, values?: Record<string, string>) => `${key}${values ? ` ${JSON.stringify(values)}` : ''}`

    it('names the program and the computer of a command', () => {
        expect(toolLabelOf('remote_exec', { computer: '#Studio-PC', command: '"/usr/local/bin/ffmpeg" -i a.mov a.mp4' }, t)).toBe('labels.remote_exec {"computer":"studio-pc","program":"ffmpeg"}')
        expect(toolActivityOf('remote_exec', { computer: 'laptop', command: 'C:\\Tools\\magick.exe convert a b' }, t)).toBe('activities.remote_exec {"computer":"laptop","program":"magick.exe"}')
        expect(toolLabelOf('request_computer_access', { computer: '#studio-pc', commands: ['python3 x.py'] }, t)).toBe('labels.request_computer_access {"computer":"studio-pc","program":"python3"}')
    })

    it('stands in while the call is still streaming', () => {
        expect(toolLabelOf('remote_exec', undefined, t)).toBe('labels.remote_exec {"computer":"computer","program":"none"}')
        expect(toolLabelOf('remote_computers', {}, t)).toBe('labels.remote_computers')
    })
})

describe('one window of the screen', () => {
    const windows = [
        { id: '1', app: 'Google Chrome', title: 'YouTube Studio', bounds: { x: 0, y: 0, width: 100, height: 100 } },
        { id: '2', app: 'Google Chrome', title: 'ChatGPT', bounds: { x: 0, y: 0, width: 100, height: 100 } },
        { id: '3', app: 'Figma', title: 'Thumbnails · Q4', bounds: { x: 0, y: 0, width: 100, height: 100 } },
    ]

    it('finds the window a coworker names by its app and part of its title, front-most first', () => {
        expect(findScreenWindow(windows, 'Chrome')?.id).toBe('1')
        expect(findScreenWindow(windows, 'google chrome', 'chatgpt')?.id).toBe('2')
        expect(findScreenWindow(windows, 'Figma', 'thumbnails')?.id).toBe('3')
        expect(findScreenWindow(windows, 'Chrome', 'Gmail')).toBeNull()
        expect(findScreenWindow(windows, 'Safari')).toBeNull()
    })

    // RER-1540: "Notes" is Notes even behind GoodNotes; a name only part of an app's still finds it.
    it('takes the app of that very name before one whose name holds it', () => {
        const bounds = { x: 0, y: 0, width: 100, height: 100 }
        const open = [
            { id: 'g', app: 'GoodNotes', title: 'Sketches', bounds },
            { id: 'n', app: 'Notes', title: 'Ideas', bounds },
        ]
        expect(findScreenWindow(open, 'Notes')?.id).toBe('n')
        expect(findScreenWindow(open, 'Good')?.id).toBe('g')
        expect(sameScreenApp('Chrome', 'Google Chrome')).toBe(true)
        expect(sameScreenApp('Code', 'Xcode')).toBe(false)
    })

    // RER-1694: a window of another virtual desktop of Windows is found, after one on screen.
    it('takes a window of the desktop on screen before one of another desktop', () => {
        const bounds = { x: 0, y: 0, width: 100, height: 100 }
        const open = [
            { id: 'away', app: 'Audials', title: 'Audials One', bounds, otherDesktop: true },
            { id: 'here', app: 'Audials', title: 'Audials One', bounds },
            { id: 'code', app: 'Code', title: 'notes.md', bounds, otherDesktop: true },
            { id: 'xcode', app: 'Xcode', title: 'App', bounds },
        ]
        expect(findScreenWindow(open, 'Audials')?.id).toBe('here')
        expect(findScreenWindow(open.slice(0, 1), 'Audials')?.id).toBe('away')
        expect(findScreenWindow(open, 'Code')?.id).toBe('code')
    })

    // RER-1098: how long a window kept for longer holds, read on the device of the person who answers.
    it('ends a kept window an hour on, at 23:59 of the same day, or never', () => {
        const afternoon = new Date(2026, 11, 15, 17, 30)
        expect(screenGrantUntil('hour', afternoon)).toBe(new Date(2026, 11, 15, 18, 30).toISOString())
        expect(screenGrantUntil('tonight', afternoon)).toBe(new Date(2026, 11, 15, 23, 59).toISOString())
        expect(screenGrantUntil('tonight', new Date(2026, 11, 15, 23, 59, 30))).toBe(new Date(2026, 11, 16, 23, 59).toISOString())
        expect(screenGrantUntil('always', afternoon)).toBeNull()
        const kept = [{ until: null }, { until: new Date(2026, 11, 15, 18).toISOString() }, { until: new Date(2026, 11, 15, 17).toISOString() }]
        expect(activeScreenGrants(kept, afternoon)).toEqual(kept.slice(0, 2))
    })

    it('reads who a screen card keeps a window for only from an engine that says so, live or reloaded from the history', () => {
        const window = { id: 'w1', app: 'Conductor', title: 'release' }
        expect(computerCardFacts({ card: { computerId: 'c1', window, lasting: { agentId: 'a1', agentName: 'Julia', routines: false } } }).lasting).toEqual({ agentId: 'a1', agentName: 'Julia', routines: false })
        expect(computerCardFacts({ type: 'json', value: { card: { computerId: 'c1', window, lasting: { agentId: 'a1', agentName: 'Julia', routines: true } } } })).toMatchObject({ computerId: 'c1', window, lasting: { agentId: 'a1', routines: true } })
        expect(computerCardFacts({ card: { computerId: 'c1', window } }).lasting).toBeNull()
        expect(computerCardFacts({ card: { computerId: 'c1', always: null, lasting: { agentId: 'a1' } } }).lasting).toBeNull()
    })

    it('refuses the keys that leave the window, however they are written', () => {
        expect(normalizeScreenCombo('Shift+Command+Tab')).toBe('cmd+shift+tab')
        expect(screenKeysLeavingTheWindow('Command+Tab')).toBe('Command+Tab')
        expect(screenKeysLeavingTheWindow('Return cmd+q')).toBe('cmd+q')
        expect(screenKeysLeavingTheWindow('ctrl+Right')).toBe('ctrl+Right')
        expect(screenKeysLeavingTheWindow('cmd+a cmd+v Return')).toBeNull()
    })

    it('refuses those keys under every name the computer knows them by', () => {
        expect(normalizeScreenCombo('Command+Option+Esc')).toBe('cmd+alt+escape')
        expect(screenKeysLeavingTheWindow('cmd+alt+esc')).toBe('cmd+alt+esc')
        expect(screenKeysLeavingTheWindow('ctrl+arrowup')).toBe('ctrl+arrowup')
        expect(screenKeysLeavingTheWindow('ctrl+ArrowLeft')).toBe('ctrl+ArrowLeft')
        expect(screenKeysLeavingTheWindow('Command+Option+Shift+Q')).toBe('Command+Option+Shift+Q')
        expect(screenKeysLeavingTheWindow('cmd+shift+q')).toBe('cmd+shift+q')
        expect(screenKeysLeavingTheWindow('ctrl+F2 ctrl+f3 F11')).toBe('ctrl+F2')
        expect(screenKeysLeavingTheWindow('esc arrowdown page_down')).toBeNull()
    })

    it('refuses on Linux the keys its desktops keep, and the Super key', () => {
        expect(screenKeysLeavingTheWindow('Super', 'linux')).toBe('Super')
        expect(screenKeysLeavingTheWindow('ctrl+a cmd+l', 'linux')).toBe('cmd+l')
        expect(screenKeysLeavingTheWindow('alt+F2', 'linux')).toBe('alt+F2')
        expect(screenKeysLeavingTheWindow('Control+Alt+Right', 'linux')).toBe('Control+Alt+Right')
        expect(screenKeysLeavingTheWindow('ctrl+alt+f3', 'linux')).toBe('ctrl+alt+f3')
        expect(screenKeysLeavingTheWindow('ctrl+alt+backspace', 'linux')).toBe('ctrl+alt+backspace')
        expect(screenKeysLeavingTheWindow('ctrl+alt+del', 'linux')).toBe('ctrl+alt+del')
        expect(screenKeysLeavingTheWindow('Control+Alt+ForwardDelete', 'win')).toBe('Control+Alt+ForwardDelete')
        expect(screenKeysLeavingTheWindow('ctrl+right ctrl+shift+t ctrl+l Return', 'linux')).toBeNull()
        expect(screenKeysRefusal('cmd+c', 'linux', 'Google Chrome')).toBe('cmd+c uses the Super key, which leaves the Google Chrome window: on Linux, shortcuts take ctrl (ctrl+a, ctrl+c).')
    })

    it('reads a window as "Chrome · ChatGPT"', () => {
        expect(screenWindowLabel({ app: 'Google Chrome', title: 'ChatGPT' })).toBe('Chrome · ChatGPT')
        expect(screenWindowLabel({ app: 'Notes', title: 'Notes' })).toBe('Notes')
    })

    it('names the action of a step on the screen', () => {
        const t = (key: string, values?: Record<string, string>) => `${key}${values ? ` ${JSON.stringify(values)}` : ''}`
        expect(toolLabelOf('remote_screen', { computer: '#lea-mbp', action: 'click' }, t)).toBe('labels.remote_screen {"computer":"lea-mbp","program":"none","action":"click"}')
        expect(toolActivityOf('remote_screen', { computer: '#lea-mbp' }, t)).toBe('activities.remote_screen {"computer":"lea-mbp","program":"none","action":"other"}')
    })
})
