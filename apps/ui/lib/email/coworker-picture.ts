// No 'server-only', see lib/email/client.ts: the lifecycle sweeper builds its emails from a
// Trigger.dev task.
import { PORTRAIT_SIZE } from '@/lib/og/coworker-portrait'
import { safeSharp } from '@/lib/images/safe-sharp'

// The picture a coworker of a white label workspace wears, beside its message in an email: a PNG
// disc, as its initials and Rerun's buddies are. Outlook on Windows shows no WebP, and an <img> there
// takes no rounded corners.
const VERSION = '1'
const BUCKET = 'coworker-images'
const BASE_IMAGE = /^\/coworker-images\/(?:contrast|analog)\/[a-z]+\.webp$/
const HOSTED_MAX_BYTES = 2 * 1024 * 1024

export function emailPictureUrl(imageUrl: string, origin: string): string {
    return `${origin}/email/coworker?src=${encodeURIComponent(imageUrl)}&v=${VERSION}`
}

// Only a base image the app serves itself, or one of the bucket the hub cut every upload into: this
// route is not an image proxy for any address.
export type PictureSource = { kind: 'base'; path: string } | { kind: 'hosted'; url: string }

export function pictureSource(src: string | null, supabaseUrl: string | undefined): PictureSource | null {
    if (!src) return null
    if (BASE_IMAGE.test(src)) return { kind: 'base', path: src }
    if (!supabaseUrl) return null
    const prefix = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/`
    const rest = src.startsWith(prefix) ? src.slice(prefix.length) : ''
    return /^[\w-]+(?:\/[\w-]+)*\.webp$/.test(rest) ? { kind: 'hosted', url: src } : null
}

export async function readPicture(source: PictureSource): Promise<Uint8Array> {
    if (source.kind === 'base') {
        const [{ readFile }, path] = await Promise.all([import('node:fs/promises'), import('node:path')])
        return new Uint8Array(await readFile(path.join(process.cwd(), 'public', source.path)))
    }
    const res = await fetch(source.url, { signal: AbortSignal.timeout(5_000) })
    if (!res.ok) throw new Error(`The picture answered ${res.status}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength > HOSTED_MAX_BYTES) throw new Error('The picture is too large')
    return bytes
}

export async function roundPicture(bytes: Uint8Array): Promise<Buffer> {
    const half = PORTRAIT_SIZE / 2
    const disc = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PORTRAIT_SIZE}" height="${PORTRAIT_SIZE}"><circle cx="${half}" cy="${half}" r="${half}"/></svg>`)
    return (await safeSharp(Buffer.from(bytes)))
        .resize(PORTRAIT_SIZE, PORTRAIT_SIZE, { fit: 'cover', position: 'centre' })
        .composite([{ input: disc, blend: 'dest-in' }])
        .png()
        .toBuffer()
}
