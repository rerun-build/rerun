import { describe, expect, it, vi } from 'vitest'

import { NORDLYS, organizationContext, organizationRow, organizationWorld } from '@/ee/test/organization-world'

vi.mock('server-only', () => ({}))
vi.mock('@/ee/services/organization-coworker-images.service', () => ({
    isHostedOrganizationImage: (_supabase: unknown, organizationId: string, folder: string, url: string) => url.startsWith(`https://cdn.test/${organizationId}/${folder}/`),
}))

const { brandSettingsOf, updateOrganizationBrand } = await import('./organization-settings.service')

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
