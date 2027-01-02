import { brand } from '@/theme/tokens'

import { bubbleFillOf, DEFAULT_CHAT_LOOK, inkOn, parseChatLook, wallpaperVeilOf } from './chat-look'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}) }))
jest.mock('expo-file-system', () => {
    const uriOf = (parts: unknown[]) => parts.map(part => (typeof part === 'string' ? part : (part as { uri: string }).uri)).join('/')
    class Entry {
        uri: string
        constructor(...parts: unknown[]) {
            this.uri = uriOf(parts)
        }
    }
    return { Directory: Entry, File: Entry, Paths: { document: { uri: 'file:///Documents' } } }
})

describe('parseChatLook', () => {
    it('keeps today’s conversation when nothing was chosen or the value cannot be read', () => {
        expect(parseChatLook(null)).toEqual(DEFAULT_CHAT_LOOK)
        expect(parseChatLook('{not json')).toEqual(DEFAULT_CHAT_LOOK)
        expect(parseChatLook(JSON.stringify({ bubble: 'pink', avatarSize: 'huge', avatarBackdrop: 'blur', textSize: 'tiny', wallpaper: 3, answerBubbles: 'no', contextGauge: 'yes' }))).toEqual(DEFAULT_CHAT_LOOK)
    })

    it('reads back every choice', () => {
        expect(parseChatLook(JSON.stringify({ bubble: 'ink', avatarSize: 'large', avatarBackdrop: 'none', textSize: 'small', wallpaper: null, answerBubbles: false, contextGauge: true }))).toEqual({ bubble: 'ink', avatarSize: 'large', avatarBackdrop: 'none', textSize: 'small', wallpaper: null, answerBubbles: false, contextGauge: true })
    })

    it('keeps the bubbles of a look saved before the choice existed', () => {
        expect(parseChatLook(JSON.stringify({ bubble: 'ink' })).answerBubbles).toBe(true)
    })

    it('finds the photo by its name in the app’s folder, which iOS moves on each update', () => {
        expect(parseChatLook(JSON.stringify({ wallpaper: '1734600000000.jpg' })).wallpaper).toBe('file:///Documents/chat-wallpaper/1734600000000.jpg')
    })
})

describe('wallpaperVeilOf', () => {
    it('covers the photo more once the answers are written straight on it', () => {
        expect(wallpaperVeilOf(DEFAULT_CHAT_LOOK)).toBe(0.3)
        expect(wallpaperVeilOf({ ...DEFAULT_CHAT_LOOK, answerBubbles: false })).toBe(0.8)
    })
})

describe('bubbleFillOf', () => {
    it('paints my bubbles in the chosen colour', () => {
        expect(bubbleFillOf('brand', '#ff6a13', '#111111')).toBe(brand.base)
        expect(bubbleFillOf('#2f9e44' as never, null, '#111111')).toBe('#2f9e44')
    })

    it('takes the coworker’s colour, Rerun’s purple for the Chief of Staff', () => {
        expect(bubbleFillOf('coworker', '#ff6a13', '#111111')).toBe('#ff6a13')
        expect(bubbleFillOf('coworker', null, '#111111')).toBe(brand.base)
    })

    it('paints ink in the text’s colour, so it flips with the mode', () => {
        expect(bubbleFillOf('ink', null, '#f5f5f7')).toBe('#f5f5f7')
    })
})

describe('inkOn', () => {
    it('keeps white on Rerun violet and every swatch, the lightest one included', () => {
        expect(inkOn(brand.base)).toBe('#ffffff')
        expect(inkOn('#4fb800')).toBe('#ffffff')
        expect(inkOn('#0a0a0a')).toBe('#ffffff')
    })

    it('writes dark on a fill too light for white: Ink in dark mode, a pale colour picked freely', () => {
        expect(inkOn('#fafafa')).toBe('#0a0a0a')
        expect(inkOn('#ffd60a')).toBe('#0a0a0a')
    })
})
