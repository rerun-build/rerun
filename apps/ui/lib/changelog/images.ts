import type { Database } from '@/app/api/database.types'
import type { SupabaseClient } from '@supabase/supabase-js'
import { uploadPublicImage } from '@/lib/images/upload'
import { randomUuid } from '@/lib/random-uuid'
import { safeSharp } from '@/lib/images/safe-sharp'

const CHANGELOG_BUCKET = 'changelog-images'

const FOLDER = 'entries'
const MAX_WIDTH = 1600
const IMMUTABLE_CACHE_CONTROL = '31536000'

// Beyond that, the popup spends several seconds on an empty frame. A shorter recording holds
// attention better than a long one anyway.
const MAX_ANIMATED_BYTES = 2_000_000

// The pixel limit counts every frame of an animation: sharp's own default, for a recording of the team.
const MAX_ANIMATED_PIXELS = 268_402_689

// An entry shows either a capture, a screen recording, or a generated image. The shared
// `uploadPublicImage` path does not pass `{ animated: true }` to sharp and would keep only the first
// frame of a GIF, without saying so. Hence this sorting upstream.
export async function uploadChangelogMedia(supabase: SupabaseClient<Database>, bytes: ArrayBuffer | Uint8Array): Promise<string> {
    const buffer = Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))

    const { pages } = await (await safeSharp(buffer)).metadata()
    if ((pages ?? 1) <= 1) return uploadPublicImage(supabase, buffer, CHANGELOG_BUCKET, FOLDER, { maxSize: MAX_WIDTH, sharpen: true })

    await supabase.storage.createBucket(CHANGELOG_BUCKET, { public: true }).catch(() => {})

    // No `.rotate()` on an animation: a GIF has no EXIF, and libvips treats the pages as one vertical
    // strip that a rotation would turn sideways.
    const animated = await (await safeSharp(buffer, { animated: true, limitInputPixels: MAX_ANIMATED_PIXELS }))
        .resize(MAX_WIDTH, null, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75, effort: 4 })
        .toBuffer()
    if (animated.byteLength > MAX_ANIMATED_BYTES) {
        throw new Error(`Animation too heavy (${Math.round(animated.byteLength / 1000)} kB). Shorten the recording or lower its frame rate.`)
    }

    const path = `${FOLDER}/${randomUuid()}.webp`
    const { error } = await supabase.storage
        .from(CHANGELOG_BUCKET)
        .upload(path, new Uint8Array(animated), { contentType: 'image/webp', cacheControl: IMMUTABLE_CACHE_CONTROL, upsert: true })
    if (error) throw new Error(error.message)

    return supabase.storage.from(CHANGELOG_BUCKET).getPublicUrl(path).data.publicUrl
}

export function shouldMirror(url: string): boolean {
    if (!/^https?:\/\//i.test(url)) return false
    try {
        const { pathname } = new URL(url)
        return !pathname.includes(`/${CHANGELOG_BUCKET}/`)
    } catch {
        return false
    }
}

// The skill may give an already hosted URL rather than a file. It is fetched so the entry does not
// depend on a host we do not control.
export async function normalizeChangelogImage(supabase: SupabaseClient<Database>, imageUrl: string): Promise<string> {
    if (!imageUrl || !shouldMirror(imageUrl)) return imageUrl
    try {
        const res = await fetch(imageUrl)
        if (!res.ok) return imageUrl
        return await uploadChangelogMedia(supabase, await res.arrayBuffer())
    } catch {
        return imageUrl
    }
}
