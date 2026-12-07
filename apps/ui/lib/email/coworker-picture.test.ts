import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import { PORTRAIT_SIZE } from '@/lib/og/coworker-portrait'

import { emailPictureUrl, pictureSource, readPicture, roundPicture } from './coworker-picture'

const SUPABASE = 'https://db.test'
const HOSTED = `${SUPABASE}/storage/v1/object/public/coworker-images/org-1/library/3f2a.webp`

describe('pictureSource', () => {
    it('takes a base image of the app and a picture of the coworker images bucket', () => {
        expect(pictureSource('/coworker-images/contrast/teal.webp', SUPABASE)).toEqual({ kind: 'base', path: '/coworker-images/contrast/teal.webp' })
        expect(pictureSource(HOSTED, `${SUPABASE}/`)).toEqual({ kind: 'hosted', url: HOSTED })
    })

    it.each([
        null,
        '',
        'https://evil.test/a.webp',
        '/coworker-images/contrast/../../secret.webp',
        '/coworker-images/other/teal.webp',
        `${SUPABASE}/storage/v1/object/public/organization-icons/org-1/a.webp`,
        `${SUPABASE}/storage/v1/object/public/coworker-images/org-1/../x.webp`,
        `${SUPABASE}/storage/v1/object/public/coworker-images/org-1/a.png`,
    ])('refuses %j', src => {
        expect(pictureSource(src, SUPABASE)).toBeNull()
    })

    it('takes no hosted picture without a Supabase address', () => {
        expect(pictureSource(HOSTED, undefined)).toBeNull()
    })
})

describe('emailPictureUrl', () => {
    it('is the disc route of the brand’s app, the picture passed whole', () => {
        const url = new URL(emailPictureUrl(HOSTED, 'https://agents.nordlys.no'))
        expect(url.origin + url.pathname).toBe('https://agents.nordlys.no/email/coworker')
        expect(pictureSource(url.searchParams.get('src'), SUPABASE)).toEqual({ kind: 'hosted', url: HOSTED })
    })
})

describe('roundPicture', () => {
    it('turns a base image into a PNG disc with see-through corners', async () => {
        const png = await roundPicture(await readPicture({ kind: 'base', path: '/coworker-images/contrast/teal.webp' }))
        const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
        expect([info.width, info.height, info.channels]).toEqual([PORTRAIT_SIZE, PORTRAIT_SIZE, 4])
        const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]
        expect(alphaAt(0, 0)).toBe(0)
        expect(alphaAt(PORTRAIT_SIZE / 2, PORTRAIT_SIZE / 2)).toBe(255)
        expect((await sharp(png).metadata()).format).toBe('png')
    })
})
