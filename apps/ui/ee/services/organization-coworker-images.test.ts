import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { BASE_COWORKER_IMAGES } from '@rerun/contracts'
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

import { hostOrganizationImage, type OrganizationImageFolder } from './organization-coworker-images.service'

const MIGRATION = path.join(process.cwd(), '../../supabase/migrations/20261207150000_organization_coworker_images.sql')

function migrationDefault(): unknown {
    const sql = readFileSync(MIGRATION, 'utf8')
    const json = /default '(\[[\s\S]*?\])'::jsonb/.exec(sql)?.[1]
    if (!json) throw new Error('The migration no longer sets the library by default')
    return JSON.parse(json)
}

describe('the base library of coworker images', () => {
    it('is the one the migration gives every organization', () => {
        expect(migrationDefault()).toEqual(BASE_COWORKER_IMAGES)
    })

    it('is served by the app, image by image', () => {
        for (const { url } of BASE_COWORKER_IMAGES) expect(existsSync(path.join(process.cwd(), 'public', url)), url).toBe(true)
    })
})

describe('a picture of the Brand page', () => {
    const LETTERING = { type: 'image/svg+xml', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="24"><rect width="120" height="24" fill="red"/></svg>') }

    async function host(folder: OrganizationImageFolder, image: { type: string; bytes: Uint8Array }) {
        const upload = vi.fn<(path: string, bytes: Uint8Array, options: { contentType: string }) => Promise<{ error: null }>>(async () => ({ error: null }))
        const bucket = { upload, getPublicUrl: (file: string) => ({ data: { publicUrl: `https://cdn.test/${file}` } }) }
        await hostOrganizationImage({ storage: { createBucket: async () => ({}), from: () => bucket } } as never, 'org', folder, image)
        const [, bytes, { contentType }] = upload.mock.calls[0]
        return { contentType, ...(await sharp(bytes).metadata()) }
    }

    it('draws the vector of a full logo at the size it keeps', async () => {
        await expect(host('wordmark', LETTERING)).resolves.toMatchObject({ contentType: 'image/webp', format: 'webp', width: 1600, height: 320 })
    })

    it('refuses a full logo that does not read', async () => {
        await expect(host('wordmark', { ...LETTERING, bytes: new TextEncoder().encode('<svg') })).rejects.toMatchObject({ code: 'imageUnreadable' })
    })

    // The second one held the server for minutes, its size being read by laying the text out (RER-1996).
    it.each([
        ['a small one', '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>'],
        ['a heavy one that declares no size', `<svg xmlns="http://www.w3.org/2000/svg"><text>${'A'.repeat(200_000)}</text></svg>`],
    ])('takes no vector that claims to be a PNG: %s', async (_, markup) => {
        await expect(host('library', { type: 'image/png', bytes: new TextEncoder().encode(markup) })).rejects.toMatchObject({ code: 'imageUnreadable' })
    }, 5_000)

    it.each(['library', 'chief-of-staff', 'sign-in'] as const)('takes no vector in %s', async folder => {
        await expect(host(folder, LETTERING)).rejects.toMatchObject({ code: 'chooseImage' })
    })
})
