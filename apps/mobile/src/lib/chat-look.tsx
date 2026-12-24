import { bestEffort, COWORKER_QUICK_COLORS, hexContrast, normalizeHex } from '@rerun/contracts'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import { createContext, use, useSyncExternalStore, type ReactNode } from 'react'
import type { TextStyle } from 'react-native'

import { buddyColor } from '@/components/buddy/look'
import { useBuddyLookOf } from '@/components/buddy/looks'
import { READABLE_WHEN_LOCKED, readWhenUnlocked } from '@/lib/keychain-read'
import { brand } from '@/theme/tokens'

// How a conversation looks, chosen on the Appearance page: the colour of my bubbles, the coworker's face
// in the header, the size of the messages' text, a photo behind them and whether the message box shows how
// full the context is (off unless switched on). Kept on the phone, like the mode.

export type BubbleTheme = 'coworker' | 'brand' | 'ink' | (typeof COWORKER_QUICK_COLORS)[number]
export type AvatarSize = 'small' | 'medium' | 'large'
export type AvatarBackdrop = 'system' | 'none'
export type ChatTextSize = 'small' | 'default' | 'large'

export type ChatLook = { bubble: BubbleTheme; wallpaper: string | null; avatarSize: AvatarSize; avatarBackdrop: AvatarBackdrop; textSize: ChatTextSize; contextGauge: boolean }

export const DEFAULT_CHAT_LOOK: ChatLook = { bubble: 'brand', wallpaper: null, avatarSize: 'medium', avatarBackdrop: 'system', textSize: 'default', contextGauge: false }

export const BUBBLE_THEMES: readonly BubbleTheme[] = ['coworker', 'brand', 'ink', ...COWORKER_QUICK_COLORS.filter(color => color !== '#7a2cf5')]

export const AVATAR_SIZES: readonly AvatarSize[] = ['small', 'medium', 'large']
export const AVATAR_BACKDROPS: readonly AvatarBackdrop[] = ['system', 'none']
export const TEXT_SIZES: readonly ChatTextSize[] = ['small', 'default', 'large']

// Medium is the header of the conversation as it is today.
const AVATAR_DIMENSIONS: Record<AvatarSize, { disc: number; buddy: number }> = {
    small: { disc: 56, buddy: 48 },
    medium: { disc: 72, buddy: 64 },
    large: { disc: 92, buddy: 84 },
}

const BUBBLE_TEXT: Record<ChatTextSize, TextStyle | undefined> = {
    small: { fontSize: 15, lineHeight: 21 },
    default: undefined,
    large: { fontSize: 18, lineHeight: 26, letterSpacing: -0.2 },
}

// Behind the messages, a veil of the background keeps the time labels readable on the photo.
export const WALLPAPER_VEIL = 0.3

const CHAT_LOOK_KEY = 'rerun.chat-look'

// The photo picked in the library is copied out of the picker's cache, which iOS may empty. iOS also moves
// the app's folder on each update: the photo is kept by its file name, its address rebuilt on reading.
const wallpaperFolder = () => new Directory(Paths.document, 'chat-wallpaper')

function wallpaperUriOf(stored: unknown): string | null {
    if (typeof stored !== 'string' || !stored) return null
    if (/^https?:\/\//.test(stored)) return stored
    return new File(wallpaperFolder(), stored).uri
}

function storedWallpaper(uri: string | null): string | null {
    if (!uri || /^https?:\/\//.test(uri)) return uri
    return uri.split('/').pop() ?? null
}

export function keepWallpaper(pickedUri: string): string {
    const folder = wallpaperFolder()
    if (folder.exists) folder.delete()
    folder.create({ intermediates: true, idempotent: true })
    const kept = new File(folder, `${Date.now()}.jpg`)
    new File(pickedUri).copy(kept)
    return kept.uri
}

export function forgetWallpaper() {
    const folder = wallpaperFolder()
    if (folder.exists) folder.delete()
}

let current: ChatLook = DEFAULT_CHAT_LOOK
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

export function parseChatLook(stored: string | null): ChatLook {
    if (!stored) return DEFAULT_CHAT_LOOK
    try {
        const raw = JSON.parse(stored) as Partial<ChatLook>
        return {
            bubble: BUBBLE_THEMES.includes(raw.bubble as BubbleTheme) ? (raw.bubble as BubbleTheme) : DEFAULT_CHAT_LOOK.bubble,
            wallpaper: wallpaperUriOf(raw.wallpaper),
            avatarSize: AVATAR_SIZES.includes(raw.avatarSize as AvatarSize) ? (raw.avatarSize as AvatarSize) : DEFAULT_CHAT_LOOK.avatarSize,
            avatarBackdrop: raw.avatarBackdrop === 'none' ? 'none' : 'system',
            textSize: TEXT_SIZES.includes(raw.textSize as ChatTextSize) ? (raw.textSize as ChatTextSize) : DEFAULT_CHAT_LOOK.textSize,
            contextGauge: raw.contextGauge === true,
        }
    } catch {
        return DEFAULT_CHAT_LOOK
    }
}

function publish(next: ChatLook) {
    current = next
    listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
    listeners.add(listener)
    if (!loading) {
        loading = readWhenUnlocked(CHAT_LOOK_KEY).then(stored => publish(parseChatLook(stored)))
        bestEffort(loading, 'mobile.chat-look.load')
    }
    return () => {
        listeners.delete(listener)
    }
}

function setChatLook(patch: Partial<ChatLook>) {
    const next = { ...current, ...patch }
    publish(next)
    bestEffort(SecureStore.setItemAsync(CHAT_LOOK_KEY, JSON.stringify({ ...next, wallpaper: storedWallpaper(next.wallpaper) }), READABLE_WHEN_LOCKED), 'mobile.chat-look.save')
}

type LookState = { look: ChatLook; setLook: (patch: Partial<ChatLook>) => void }

// A look shown without being kept: the live preview of the Appearance page.
const PreviewContext = createContext<ChatLook | null>(null)

export function ChatLookPreview({ look, children }: { look: ChatLook; children: ReactNode }) {
    return <PreviewContext value={look}>{children}</PreviewContext>
}

export function useChatLook(): LookState {
    const kept = useSyncExternalStore(subscribe, () => current)
    const preview = use(PreviewContext)
    return { look: preview ?? kept, setLook: setChatLook }
}

// Who the conversation is with, for "the coworker's colour". The Chief of Staff has none: null. Outside a
// conversation (a Brain page), undefined: the text keeps its size there.
const ChatSubjectContext = createContext<string | null | undefined>(undefined)

export function ChatSubject({ agentId, children }: { agentId: string | null; children: ReactNode }) {
    return <ChatSubjectContext value={agentId}>{children}</ChatSubjectContext>
}

export function useCoworkerColor(agentId: string | null): string | null {
    const look = useBuddyLookOf(agentId ?? '')
    return agentId ? buddyColor(agentId, look) : null
}

// The fill of a theme for a given conversation. `ink` is the text's colour, so it flips with the mode.
export function bubbleFillOf(bubble: BubbleTheme, coworkerColor: string | null, foreground: string): string {
    if (bubble === 'ink') return foreground
    if (bubble === 'brand') return brand.base
    if (bubble === 'coworker') return coworkerColor ?? brand.base
    return bubble
}

const WHITE = '#ffffff'
const DARK_INK = '#0a0a0a'

// White on every swatch of the palette, dark on a fill too light for it (Ink in dark mode, a pale colour
// picked freely): the threshold of the coworker's face on the desktop (apps/engine/src/desktop/look.ts).
export function inkOn(fill: string): string {
    const hex = normalizeHex(fill)
    return hex && hexContrast(hex, WHITE) < 2 ? DARK_INK : WHITE
}

// The text's colour inside my bubble, for what it holds: the message, a quote, a voice player.
const BubbleInkContext = createContext(WHITE)

export function BubbleInk({ value, children }: { value: string; children: ReactNode }) {
    return <BubbleInkContext value={value}>{children}</BubbleInkContext>
}

export function useBubbleInk(): string {
    return use(BubbleInkContext)
}

// My bubble in the conversation it sits in: its fill and the ink that reads on it.
export function useBubbleFill(foreground: string): { fill: string; ink: string } {
    const { look } = useChatLook()
    const fill = bubbleFillOf(look.bubble, useCoworkerColor(use(ChatSubjectContext) ?? null), foreground)
    return { fill, ink: inkOn(fill) }
}

export function useBubbleTextStyle(): TextStyle | undefined {
    const size = BUBBLE_TEXT[useChatLook().look.textSize]
    return use(ChatSubjectContext) === undefined ? undefined : size
}

export function useHeaderFace() {
    const { look } = useChatLook()
    return { ...AVATAR_DIMENSIONS[look.avatarSize], backdrop: look.avatarBackdrop }
}
