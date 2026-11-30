import { COWORKER_STICKER_MAX_CHARS, COWORKER_STICKER_SIZE, type CoworkerSticker } from '@rerun/contracts'

export const STICKER_EMOJI = ['🦊', '🐙', '🦉', '🐝', '🐢', '🦄', '🤖', '👾', '🧠', '💼', '📈', '💰', '🛒', '📦', '📣', '✍️', '🎨', '📸', '🎧', '🧪', '🔍', '🛠️', '📅', '⭐'] as const

export type FitRect = { x: number; y: number; width: number; height: number }

export function fitInSquare(width: number, height: number, size = COWORKER_STICKER_SIZE): FitRect {
    if (width <= 0 || height <= 0) return { x: 0, y: 0, width: size, height: size }
    const scale = Math.min(size / width, size / height)
    const fitWidth = Math.round(width * scale)
    const fitHeight = Math.round(height * scale)
    return { x: Math.round((size - fitWidth) / 2), y: Math.round((size - fitHeight) / 2), width: fitWidth, height: fitHeight }
}

export function firstEmoji(text: string): string | null {
    const trimmed = text.trim()
    if (!trimmed) return null
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const first = segmenter.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? ''
    return /^\p{Extended_Pictographic}/u.test(first) ? first : null
}

export class StickerError extends Error {
    constructor(readonly reason: 'unreadable' | 'tooLarge') {
        super(reason)
    }
}

export async function imageFileToSticker(file: Blob): Promise<CoworkerSticker> {
    const bitmap = await createImageBitmap(file).catch(() => {
        throw new StickerError('unreadable')
    })
    const canvas = document.createElement('canvas')
    canvas.width = COWORKER_STICKER_SIZE
    canvas.height = COWORKER_STICKER_SIZE
    const context = canvas.getContext('2d')
    if (!context) throw new StickerError('unreadable')
    const rect = fitInSquare(bitmap.width, bitmap.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height)
    bitmap.close()
    const src = canvas.toDataURL('image/png')
    if (src.length > COWORKER_STICKER_MAX_CHARS) throw new StickerError('tooLarge')
    return { kind: 'image', src }
}
