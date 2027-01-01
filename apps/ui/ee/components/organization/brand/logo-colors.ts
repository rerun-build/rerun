import { brandPalette, normalizeHex, type ThemeMode } from '@rerun/contracts'

// The colours offered first: the light app wears each as it is.
export const KEPT_SWATCHES = ['#3B6BF6', '#7C3AED', '#DB2777', '#0E7490', '#2F6B4F', '#1E3A8A'] as const

// What the clients' app does with a colour. `status`: it already means something there. `adjusted`: a shade the app
// moves so text stays readable on it.
type ColorFate = { kind: 'kept' } | { kind: 'none' } | { kind: 'status'; status: NonNullable<ReturnType<typeof brandPalette>['guarded']> } | { kind: 'adjusted' }

type Rgb = [number, number, number]

const rgbOf = (hex: string): Rgb => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb
const distance = (a: Rgb, b: Rgb) => a.reduce((total, value, channel) => total + Math.abs(value - b[channel]!), 0)

// Under it, two shades read as the same colour.
const UNSEEN = 12

export function colorFate(color: string | null, theme: ThemeMode): ColorFate {
    const source = normalizeHex(color)
    const palette = brandPalette(source)
    if (!source || palette.neutral) return { kind: 'none' }
    if (palette.guarded) return { kind: 'status', status: palette.guarded }
    return { kind: distance(rgbOf(palette[theme].brand), rgbOf(source)) <= UNSEEN ? 'kept' : 'adjusted' }
}

export function isWorn(color: string): boolean {
    const { kind } = colorFate(color, 'light')
    return kind === 'kept' || kind === 'adjusted'
}

const SIDE = 48
const OPAQUE = 200
const GREY_SPREAD = 40
const SAME_COLOR = 90

const hexOf = (color: Rgb) => `#${color.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`.toUpperCase()

// The colours of these pixels, most present first: greys and see-through pixels left out, near shades merged.
export function mainColors(pixels: ArrayLike<number>, limit = 3): string[] {
    const buckets = new Map<string, { count: number; sum: Rgb }>()
    for (let index = 0; index + 3 < pixels.length; index += 4) {
        const color: Rgb = [pixels[index]!, pixels[index + 1]!, pixels[index + 2]!]
        if (pixels[index + 3]! < OPAQUE || Math.max(...color) - Math.min(...color) < GREY_SPREAD) continue
        const key = color.map(value => value >> 5).join('-')
        const { count, sum } = buckets.get(key) ?? { count: 0, sum: [0, 0, 0] }
        buckets.set(key, { count: count + 1, sum: [sum[0] + color[0], sum[1] + color[1], sum[2] + color[2]] })
    }
    const picked: Rgb[] = []
    for (const { count, sum } of [...buckets.values()].sort((a, b) => b.count - a.count)) {
        const mean: Rgb = [sum[0] / count, sum[1] / count, sum[2] / count]
        if (picked.some(other => distance(other, mean) < SAME_COLOR)) continue
        picked.push(mean)
        if (picked.length === limit) break
    }
    return picked.map(hexOf)
}

// Read on a small copy of the logo. One that cannot be read suggests nothing: its colours are only a shortcut.
export async function logoColors(url: string): Promise<string[]> {
    try {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = SIDE
        canvas.height = SIDE
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return []
        context.drawImage(image, 0, 0, SIDE, SIDE)
        return mainColors(context.getImageData(0, 0, SIDE, SIDE).data)
    } catch {
        return []
    }
}
