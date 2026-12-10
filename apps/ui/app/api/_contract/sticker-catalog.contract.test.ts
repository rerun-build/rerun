import { mobileApi } from '@rerun/contracts'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

// What the phone's sticker picker reads: the pack's icons a page at a time, and a picture shrunk by the hub.
vi.mock('@/lib/auth/two-step/gate', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/auth/two-step/gate')>()),
    readSettledUser: async () => ({ id: 'user-1', is_anonymous: false }),
}))
vi.mock('@/supabase/server', () => ({ createClient: async () => ({}), getRequestAccessToken: async () => 'token' }))
vi.mock('@/app/api/v1/_lib/build-days', () => ({ recordBuildDay: () => {} }))

const PACK = Array.from({ length: 70 }, (_, index) => `Shape${String(index).padStart(2, '0')}`)
vi.mock('@rerun/cloud/sticker-icons', () => ({
    POPULAR_STICKER_ICONS: ['Rocket', 'NotInThePack'],
    loadStickerIconNames: async () => [...PACK, 'Rocket', 'RocketLaunch'].sort(),
    loadStickerIconSvg: async (name: string) => `<svg viewBox="0 0 24 24"><title>${name}</title></svg>`,
}))

describe('the sticker icons a phone lists', () => {
    it('answers the popular icons first, a page at a time, each drawn', async () => {
        const { GET } = await import('@/app/api/v1/sticker-icons/route')
        const res = await callRoute(GET, mobileApi.listStickerIcons, { query: {} })
        expect(res.headers.get('cache-control')).toContain('max-age')
        const page = (await expectContract(mobileApi.listStickerIcons, res)) as { total: number; icons: { name: string; svg: string }[] }
        expect(page.total).toBe(72)
        expect(page.icons).toHaveLength(60)
        expect(page.icons[0]).toEqual({ name: 'Rocket', svg: '<svg viewBox="0 0 24 24"><title>Rocket</title></svg>' })

        const next = (await expectContract(mobileApi.listStickerIcons, await callRoute(GET, mobileApi.listStickerIcons, { query: { offset: 60 } }))) as { icons: { name: string }[] }
        expect(next.icons).toHaveLength(12)
        expect(new Set([...page.icons, ...next.icons].map(icon => icon.name)).size).toBe(72)
    })

    it('answers the icons a search finds by the words of their name', async () => {
        const { GET } = await import('@/app/api/v1/sticker-icons/route')
        const page = (await expectContract(mobileApi.listStickerIcons, await callRoute(GET, mobileApi.listStickerIcons, { query: { q: 'rocket launch' } }))) as { total: number; icons: { name: string }[] }
        expect(page).toMatchObject({ total: 1, icons: [{ name: 'RocketLaunch' }] })
    })
})

describe('the picture a phone picks for a sticker', () => {
    it('comes back as a 64 pixel square PNG, its proportions kept', async () => {
        const { POST } = await import('@/app/api/v1/sticker-pictures/route')
        const wide = await sharp({ create: { width: 400, height: 200, channels: 4, background: { r: 15, g: 82, b: 255, alpha: 1 } } }).jpeg().toBuffer()
        const sticker = (await expectContract(mobileApi.shrinkStickerPicture, await callRoute(POST, mobileApi.shrinkStickerPicture, { body: { data: wide.toString('base64') } }))) as { kind: string; src: string }
        expect(sticker.kind).toBe('image')
        const png = await sharp(Buffer.from(sticker.src.replace('data:image/png;base64,', ''), 'base64')).metadata()
        expect({ format: png.format, width: png.width, height: png.height, alpha: png.hasAlpha }).toEqual({ format: 'png', width: 64, height: 64, alpha: true })
    })

    it('refuses what is not a picture with its code', async () => {
        const { POST } = await import('@/app/api/v1/sticker-pictures/route')
        const res = await callRoute(POST, mobileApi.shrinkStickerPicture, { body: { data: Buffer.from('not a picture').toString('base64') } })
        expect(await expectContract(mobileApi.shrinkStickerPicture, res, 422)).toMatchObject({ code: 'stickerPictureUnreadable' })
    })
})
