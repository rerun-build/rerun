import { isRasterImage } from '@rerun/contracts'
import type { Sharp, SharpOptions } from 'sharp'

// sharp hands image work to libvips on the libuv thread pool. An image the engine did not make itself (one
// a shared coworker or a template left in the workspace, the icon of a brand) could be a decompression bomb
// that pins a thread, so its pipeline is built here, with a wall on its time and on its canvas. That wall
// does not stop an SVG, whose drawing nothing can interrupt, and none is expected here whatever the name of
// the file says: only raster bytes are read.
const SHARP_TIMEOUT_SECONDS = 15
const SHARP_MAX_INPUT_PIXELS = 100_000_000

export async function safeSharp(bytes: Buffer, opts?: SharpOptions): Promise<Sharp> {
    if (!isRasterImage(bytes)) throw new Error('not a PNG, JPEG, GIF or WebP image')
    const { default: sharp } = await import('sharp')
    return sharp(bytes, { limitInputPixels: SHARP_MAX_INPUT_PIXELS, ...opts }).timeout({ seconds: SHARP_TIMEOUT_SECONDS })
}
