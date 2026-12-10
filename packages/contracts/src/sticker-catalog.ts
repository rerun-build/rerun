import { z } from 'zod'

import { coworkerLookSchema, STICKER_EMOJI_MAX_LENGTH, STICKER_EMOJI_PATTERN } from './coworker-look.js'

// What a sticker is picked from, shared by the web's picker and the mobile app's.

// The emoji the text starts with, a joined sequence or a flag counting as one: the longest start the
// sticker's own pattern takes. Hermes has no Intl.Segmenter, and an app's compiler may rewrite the
// pattern's source.
export function firstEmoji(text: string): string | null {
    const trimmed = text.trim()
    for (let length = Math.min(trimmed.length, STICKER_EMOJI_MAX_LENGTH); length > 0; length--) {
        const start = trimmed.slice(0, length)
        if (STICKER_EMOJI_PATTERN.test(start)) return start
    }
    return null
}

// Every word of the query is found in the words of an entry.
export function matchesEveryWord(words: string, query: string): boolean {
    return query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every(term => words.includes(term))
}

// The words a search finds an icon by, from its PascalCase name: `ChartBarTrendUp` → `chart bar trend up`.
export const stickerIconWords = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()

// `label` is its English name, `words` the name and tags a search matches.
export type StickerEmoji = { emoji: string; label: string; words: string }
export type StickerEmojiCategory = { id: StickerEmojiCategoryId; emoji: StickerEmoji[] }

export const STICKER_EMOJI_CATEGORIES = ['people', 'nature', 'food', 'activities', 'travel', 'objects', 'symbols', 'flags'] as const
export type StickerEmojiCategoryId = (typeof STICKER_EMOJI_CATEGORIES)[number]
export const STICKER_EMOJI_COUNT = 1870

// Emojibase's groups: 2 holds the skin tones and hair parts, never shown alone.
const CATEGORY_OF_GROUP: Record<number, StickerEmojiCategoryId> = { 0: 'people', 1: 'people', 3: 'nature', 4: 'food', 5: 'travel', 6: 'activities', 7: 'objects', 8: 'symbols', 9: 'flags' }
// Newer emoji draw as an empty box on the systems many people still run.
const NEWEST_VERSION = 15

// One entry of emojibase-data's `en/data.json`, which each app loads itself.
export type EmojibaseEntry = { emoji: string; label: string; tags?: string[]; group?: number; order?: number; version: number }

export function stickerEmojiCategories(data: readonly EmojibaseEntry[]): StickerEmojiCategory[] {
    const byCategory = new Map<StickerEmojiCategoryId, StickerEmoji[]>(STICKER_EMOJI_CATEGORIES.map(id => [id, []]))
    for (const entry of [...data].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
        const category = entry.group == null ? undefined : CATEGORY_OF_GROUP[entry.group]
        if (!category || entry.version > NEWEST_VERSION) continue
        byCategory.get(category)?.push({ emoji: entry.emoji, label: entry.label, words: [entry.label, ...(entry.tags ?? [])].join(' ').toLowerCase() })
    }
    return STICKER_EMOJI_CATEGORIES.map(id => ({ id, emoji: byCategory.get(id) ?? [] }))
}

// The icons of the pack a phone lists, a page at a time: the popular ones first, or the ones a search
// finds. Each comes drawn, the phone cannot load the pack's components.
export const STICKER_ICON_PAGE = 60
export const stickerIconPageQuerySchema = z.object({
    q: z.string().trim().max(64).optional(),
    offset: z.coerce.number().int().min(0).default(0),
})
export const stickerIconPageSchema = z.object({
    total: z.number().int(),
    icons: z.array(z.object({ name: z.string(), svg: z.string() })),
})
export type StickerIconPage = z.infer<typeof stickerIconPageSchema>

// A picture a phone picked for a sticker, as base64: the hub shrinks it, a phone has no canvas. The
// proxy truncates a body past 10 MB.
export const STICKER_PICTURE_MAX_CHARS = 8_000_000
export const stickerPictureSchema = z.object({ data: z.string().min(1).max(STICKER_PICTURE_MAX_CHARS) })

// The look a coworker wears as it is saved, for the phone's editor: the board adapts it to older builds.
export const savedCoworkerLookSchema = z.object({ look: coworkerLookSchema.nullable() })
