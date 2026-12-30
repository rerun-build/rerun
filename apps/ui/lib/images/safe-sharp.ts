import { isRasterImage } from '@rerun/contracts'
import type { Sharp, SharpOptions } from 'sharp'

import { drawVector } from './draw-vector'

// sharp hands image work to libvips on the libuv thread pool (4 threads by default), where a hostile
// image can pin a thread, and a handful of them freeze every image the hub draws. So any sharp pipeline
// fed bytes a person supplied (an uploaded or linked logo, a brand icon, a published file, an org or
// changelog image) is built here. A raster image gets a wall on its time and on its canvas. Anything
// else may be an SVG, which that wall does not stop: it is drawn apart first (`drawVector`), and the
// pipeline starts from the PNG. Bytes we produce ourselves (our own SVGs, a screenshot we captured) do
// not go through it; `sharp-timeout.test.ts` holds that line.
const SHARP_TIMEOUT_SECONDS = 15
const SHARP_MAX_INPUT_PIXELS = 100_000_000
const VECTOR_SIDE = 2048

function toBuffer(input: Buffer | ArrayBuffer | Uint8Array): Buffer {
    if (Buffer.isBuffer(input)) return input
    if (input instanceof Uint8Array) return Buffer.from(input.buffer, input.byteOffset, input.byteLength)
    return Buffer.from(input)
}

export async function safeSharp(input: Buffer | ArrayBuffer | Uint8Array, opts?: SharpOptions): Promise<Sharp> {
    const { default: sharp } = await import('sharp')
    const bytes = toBuffer(input)
    const raster = isRasterImage(bytes) ? bytes : await drawVector(bytes, VECTOR_SIDE)
    return sharp(raster, { limitInputPixels: SHARP_MAX_INPUT_PIXELS, ...opts }).timeout({ seconds: SHARP_TIMEOUT_SECONDS })
}
