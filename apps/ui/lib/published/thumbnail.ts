import 'server-only'
import type { Database } from '@/app/api/database.types'
import { capturePage } from '@/lib/og/shot'
import { mintAccessTicket } from '@/lib/published/access-ticket'
import { loadPublished, opensInViewer, type PublishedEntry } from '@/lib/published/gate'
import { VIEWER_DOCUMENT_READY } from '@/lib/published/marker'
import { publishedOriginOf } from '@/lib/published/origin'
import { viewerKindOf } from '@/lib/published/viewer-kind'
import { publishedMachineOf } from '@/lib/published/machine'
import { readInPassing } from '@/lib/published/source'
import { thumbnailKeyFor } from '@/lib/services/publish'
import { removeFromMachine, thumbnailKeyBeside, uploadToMachine, versionFolderOf } from '@/lib/services/publish-machine'
import { PUBLISHED_BUCKET, removeFromBucket } from '@/lib/services/publish-storage'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { safeSharp } from '@/lib/images/safe-sharp'

const THUMB_WIDTH = 1280
const THUMB_HEIGHT = 800
const THUMB_SCALE = 0.5

// No capture for what has nothing to look at: the grid shows the file's icon instead.
function isCapturable(contentType: string): boolean {
    return !contentType.startsWith('video/') && !contentType.startsWith('audio/') && !contentType.startsWith('application/zip') && contentType !== 'application/octet-stream'
}

async function imageThumbnail(entry: PublishedEntry): Promise<Buffer | null> {
    const image = await readInPassing(entry, entry.storage_key)
    if (!image) return null
    return (await safeSharp(image))
        .resize(THUMB_WIDTH * THUMB_SCALE, THUMB_HEIGHT * THUMB_SCALE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer()
}

// The capture service opens the link like a member would: a one-minute ticket for this access
// version, redeemed on the page's own host, then the page itself.
async function pageThumbnail(entry: PublishedEntry, requestUrl: string): Promise<Buffer | null> {
    const { slug } = entry
    const origin = await publishedOriginOf(entry)
    if (!origin) return null
    const drawnInBrowser = opensInViewer(entry) && ['markdown', 'csv'].includes(viewerKindOf(entry.content_type, entry.source_path))
    const ticket = mintAccessTicket({ slug, v: entry.access_version, grant: 'shot', sub: 'shot' })
    const capture = await capturePage(`${origin}/__rerun/auth?ticket=${encodeURIComponent(ticket)}&next=%2F`, {
        requestUrl,
        width: THUMB_WIDTH,
        height: THUMB_HEIGHT,
        scale: THUMB_SCALE,
        format: 'png',
        fresh: true,
        waitFor: drawnInBrowser ? `[${VIEWER_DOCUMENT_READY}]` : null,
        dark: false,
    })
    return capture.body
}

type StoredThumbnail = { key: string; discard: () => Promise<void> }

// Beside the version it shows, and gone with it.
async function storeThumbnail(entry: PublishedEntry, image: Buffer): Promise<StoredThumbnail | null> {
    if (entry.stored_on !== 'machine') {
        const supabase = createServiceRoleClient()
        const key = thumbnailKeyFor(entry.workspace_id, entry.slug, Date.now())
        const { error } = await supabase.storage.from(PUBLISHED_BUCKET).upload(key, image, { contentType: 'image/png', upsert: true })
        if (error) throw new Error(error.message)
        return { key, discard: () => removeFromBucket(supabase, [key]) }
    }
    const machine = await publishedMachineOf(entry)
    if (!machine) return null
    const key = thumbnailKeyBeside(entry.storage_key)
    await uploadToMachine(machine, key, image)
    return { key, discard: () => removeFromMachine(machine, versionFolderOf(key)) }
}

// Best effort, after the publish answered: a link without a thumbnail shows its icon.
export async function captureThumbnail(slug: string, requestUrl: string): Promise<void> {
    try {
        const entry = await loadPublished(slug)
        if (!entry || !isCapturable(entry.content_type)) return

        const isImage = entry.kind === 'file' && entry.content_type.startsWith('image/')
        const body = isImage ? await imageThumbnail(entry) : await pageThumbnail(entry, requestUrl)
        if (!body || body.byteLength === 0) return

        const stored = await storeThumbnail(entry, body)
        if (!stored) return
        const { data: updated, error } = await createServiceRoleClient().from('published_files').update<Database['public']['Tables']['published_files']['Update']>({ thumbnail_key: stored.key }).eq('id', entry.id).eq('storage_key', entry.storage_key).select('id')
        if (error) throw new Error(error.message)
        // Republished meanwhile, the link has other bytes and its own capture on the way: this one just
        // brought back the folder of a version that is gone.
        if (updated.length === 0) await stored.discard()
    } catch (err) {
        console.warn('[published] thumbnail capture failed', slug, err instanceof Error ? err.message : err)
    }
}
