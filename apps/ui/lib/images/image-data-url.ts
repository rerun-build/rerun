import 'server-only'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { safeSharp } from './safe-sharp'

const FETCH_TIMEOUT_MS = 5_000

type Drawn = {
    // The square the picture is fitted in, its proportions kept. Its own size when left out.
    side?: number
    // A mark drawn in white, for a white ground: its shape alone, in black.
    blackened?: boolean
}

// A file the app serves itself (`/services/slack.png?tone=dark`) is read where it lies: the app may not reach its own
// public address. The URL parser drops the query and keeps `..` inside the folder.
async function readImage(src: string): Promise<Buffer> {
    if (src.startsWith('/')) return readFile(path.join(process.cwd(), 'public', new URL(src, 'http://localhost').pathname))
    const res = await fetch(src, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`image responded ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
}

// A picture as satori reads it: it knows neither WebP nor the size of an SVG. Throws when there is none to show.
export async function fetchImageDataUrl(src: string, { side, blackened = false }: Drawn = {}): Promise<string> {
    let image = await safeSharp(await readImage(src))
    if (side) image = image.resize(side, side, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    if (blackened) image = image.composite([{ input: { create: { width: 1, height: 1, channels: 4, background: '#000' } }, tile: true, blend: 'in' }])
    return `data:image/png;base64,${(await image.png().toBuffer()).toString('base64')}`
}
