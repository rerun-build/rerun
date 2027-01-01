import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

import { NORDLYS, organizationContext, organizationRow, organizationWorld } from '@/ee/test/organization-world'

vi.mock('server-only', () => ({}))
vi.mock('@/ee/services/organization-coworker-images.service', () => ({
    isHostedOrganizationImage: (_supabase: unknown, organizationId: string, folder: string, url: string) => url.startsWith(`https://cdn.test/${organizationId}/${folder}/`),
}))

const { brandSettingsOf, hostIcon, updateOrganizationBrand } = await import('./organization-settings.service')

const HOSTED_LIGHT = `https://cdn.test/${NORDLYS}/wordmark/light.webp`
const HOSTED_HALF = `https://cdn.test/${NORDLYS}/sign-in/half.webp`

function brandForm(pictures: Record<string, string>): FormData {
    const form = new FormData()
    form.append('name', 'Nordlys')
    form.append('color', '#0a7d5a')
    for (const [key, value] of Object.entries(pictures)) form.append(key, value)
    return form
}

async function save(pictures: Record<string, string>, saved: Record<string, unknown> = {}) {
    const world = organizationWorld({ organizations: [organizationRow(saved)] })
    await updateOrganizationBrand(organizationContext(world), brandForm(pictures))
    return world.rows('organizations').find(row => row.id === NORDLYS)!
}

describe('the full logo and the sign-in half of a brand', () => {
    it('keeps what was hosted for this organization', async () => {
        const row = await save({ wordmarkLight: HOSTED_LIGHT, wordmarkDark: '', signInPanel: 'image', signInImage: HOSTED_HALF })
        expect(row).toMatchObject({ wordmark_light_url: HOSTED_LIGHT, wordmark_dark_url: null, sign_in_panel: 'image', sign_in_image_url: HOSTED_HALF })
    })

    it('keeps an address already saved, and takes one away when it comes back empty', async () => {
        const row = await save({ wordmarkLight: 'https://old.test/light.webp', wordmarkDark: '' }, { wordmark_light_url: 'https://old.test/light.webp', wordmark_dark_url: 'https://old.test/dark.webp' })
        expect(row).toMatchObject({ wordmark_light_url: 'https://old.test/light.webp', wordmark_dark_url: null })
    })

    it('leaves alone what the page did not send', async () => {
        const row = await save({}, { wordmark_light_url: HOSTED_LIGHT, sign_in_panel: 'colors' })
        expect(row).toMatchObject({ wordmark_light_url: HOSTED_LIGHT, sign_in_panel: 'colors' })
    })

    it('keeps the sign-in picture while another panel is picked, and gives it back to the page', async () => {
        const row = await save({ signInPanel: 'colors' }, { sign_in_panel: 'image', sign_in_image_url: HOSTED_HALF })
        expect(row).toMatchObject({ sign_in_panel: 'colors', sign_in_image_url: HOSTED_HALF })
        expect(brandSettingsOf(row as never).pictures).toEqual({ wordmarkLight: null, wordmarkDark: null, signInPanel: 'colors', signInImageUrl: HOSTED_HALF })
    })

    it('refuses a picture hosted anywhere else', async () => {
        await expect(save({ wordmarkLight: 'https://elsewhere.test/logo.png' })).rejects.toThrow()
        await expect(save({ signInImage: `https://cdn.test/${NORDLYS}/library/a.webp` })).rejects.toThrow()
        await expect(save({ signInPanel: 'video' })).rejects.toThrow()
    })
})

describe('the icon of a brand', () => {
    it('goes when it is taken away, and stays otherwise', async () => {
        const saved = { icon_url: 'https://cdn.test/icon.png' }
        expect(await save({ iconRemoved: 'true' }, saved)).toMatchObject({ icon_url: null })
        expect(await save({}, saved)).toMatchObject(saved)
    })

    const vector = (attributes: string) => new File([`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}><rect width="100%" height="100%" fill="red"/></svg>`], 'logo.svg', { type: 'image/svg+xml' })

    async function host(file: File) {
        const upload = vi.fn<(path: string, bytes: Uint8Array, options: { contentType: string }) => Promise<{ error: null }>>(async () => ({ error: null }))
        const bucket = { upload, getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/${path}` } }) }
        const url = await hostIcon({ storage: { createBucket: async () => ({}), from: () => bucket } } as never, NORDLYS, file)
        const [, bytes, { contentType }] = upload.mock.calls[0]
        return { url, contentType, kept: bytes, ...(await sharp(bytes).metadata()) }
    }

    it.each(['width="24" height="24"', 'width="120.5" height="120.5"', 'viewBox="0 0 24 24"'])('keeps a vector (%s) as a PNG of 512 px, never as it came', async attributes => {
        const icon = await host(vector(attributes))
        expect(icon).toMatchObject({ contentType: 'image/png', format: 'png', width: 512, height: 512 })
        expect(icon.url).toMatch(/\.png$/)
    })

    it('refuses a vector that is not square, or that does not read', async () => {
        await expect(host(vector('width="48" height="24"'))).rejects.toMatchObject({ code: 'brandIconNotSquare' })
        await expect(host(new File(['<svg'], 'logo.svg', { type: 'image/svg+xml' }))).rejects.toMatchObject({ code: 'imageUnreadable' })
    })

    it('draws a hostile vector without running, reading nor keeping any of it', async () => {
        const hostile = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="24" height="24" onload="alert(1)">
            <script>alert(1)</script>
            <style>@import url(https://out.test/a.css);</style>
            <foreignObject width="24" height="24"><body xmlns="http://www.w3.org/1999/xhtml" onload="alert(1)">owned</body></foreignObject>
            <image href="file:///etc/passwd" xlink:href="https://out.test/a.png" width="24" height="24"/>
            <rect width="24" height="24" fill="#ff0000"/>
        </svg>`
        const { kept, ...icon } = await host(new File([hostile], 'logo.svg', { type: 'image/svg+xml' }))
        expect(icon).toMatchObject({ contentType: 'image/png', format: 'png', width: 512, height: 512 })
        expect([...(await sharp(kept).ensureAlpha().extract({ left: 256, top: 256, width: 1, height: 1 }).raw().toBuffer())]).toEqual([255, 0, 0, 255])
        const text = Buffer.from(kept).toString('latin1')
        for (const trace of ['<svg', 'alert(1)', 'out.test', 'owned']) expect(text, trace).not.toContain(trace)
    })

    it('still refuses a small PNG and another format', async () => {
        const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: 'red' } }).png().toBuffer()
        await expect(host(new File([new Uint8Array(png)], 'logo.png', { type: 'image/png' }))).rejects.toMatchObject({ code: 'brandIconTooSmall' })
        await expect(host(new File(['gif'], 'logo.gif', { type: 'image/gif' }))).rejects.toMatchObject({ code: 'chooseImage' })
    })
})
