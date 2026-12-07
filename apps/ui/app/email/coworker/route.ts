import { pictureSource, readPicture, roundPicture } from '@/lib/email/coworker-picture'

export const runtime = 'nodejs'

// A white label coworker's picture, beside its message in an email, as a PNG disc.
export async function GET(req: Request) {
    const source = pictureSource(new URL(req.url).searchParams.get('src'), process.env.NEXT_PUBLIC_SUPABASE_URL)
    if (!source) return new Response('Unknown picture', { status: 400 })

    try {
        const png = await roundPicture(await readPicture(source))
        return new Response(new Uint8Array(png), {
            headers: {
                'Content-Type': 'image/png',
                // An uploaded picture never changes at its address, and the URL carries a version.
                'Cache-Control': 'public, max-age=31536000, immutable',
            },
        })
    } catch (error) {
        console.error('[email] coworker picture failed', error)
        return new Response('Picture unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } })
    }
}
