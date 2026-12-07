import { EMPTY_THEME } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const STORAGE = 'https://db.example.test'
vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', STORAGE)
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => null }))

const { parseGoogleCss, readGoogleCatalog, saveOrganizationTheme } = await import('./organization-theme.service')

const WOFF2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3])
const GOOGLE_CSS = `/* arabic */
@font-face {
  font-family: 'Fraunces';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/fraunces/arabic.woff2) format('woff2');
  unicode-range: U+0600-06FF;
}
/* latin */
@font-face {
  font-family: 'Fraunces';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/fraunces/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF, U+0131;
}`

function world(saved: unknown = null) {
    const uploads: string[] = []
    const written: { theme?: unknown }[] = []
    const supabase = {
        from: () => ({ update: (row: { theme?: unknown }) => (written.push(row), { eq: async () => ({ error: null }) }) }),
        storage: {
            createBucket: async () => ({}),
            from: () => ({
                upload: async (path: string) => (uploads.push(path), { error: null }),
                getPublicUrl: (path: string) => ({ data: { publicUrl: `${STORAGE}/storage/v1/object/public/organization-fonts/${path}` } }),
            }),
        },
    }
    return { ctx: { supabase, organization: { id: 'org-1', theme: saved } } as never, uploads, written }
}

const fetchMock = vi.fn(async (url: string) => (url.startsWith('https://fonts.googleapis.com/') ? new Response(GOOGLE_CSS) : new Response(WOFF2)))

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockClear()
})

describe('saveOrganizationTheme', () => {
    it('copies a Google font to Rerun’s storage, without the alphabets the app keeps its own faces for', async () => {
        const { ctx, uploads, written } = world()
        const theme = await saveOrganizationTheme(ctx, { fonts: { heading: { source: 'google', family: 'Fraunces' } } })
        expect(uploads).toHaveLength(1)
        expect(theme.fonts.heading).toEqual({ source: 'google', family: 'Fraunces', faces: [{ url: expect.stringMatching(`^${STORAGE}/storage/v1/object/public/organization-fonts/org-1/`), weight: '400', style: 'normal', unicodeRange: 'U+0000-00FF, U+0131' }] })
        expect(JSON.stringify(written[0].theme)).not.toContain('gstatic')
    })

    it('copies once the file a variable font serves for every weight', async () => {
        const variable = [400, 500, 600, 700].map(weight => `/* latin */\n@font-face { font-style: normal; font-weight: ${weight}; src: url(https://fonts.gstatic.com/s/inter/latin.woff2) format('woff2'); unicode-range: U+0000-00FF; }`).join('\n')
        fetchMock.mockImplementationOnce(async () => new Response(variable))
        const { ctx, uploads } = world()
        const theme = await saveOrganizationTheme(ctx, { fonts: { text: { source: 'google', family: 'Inter' } } })
        expect(uploads).toHaveLength(1)
        expect(theme.fonts.text?.faces?.map(face => face.weight)).toEqual(['400', '500', '600', '700'])
    })

    it('keeps the copy of a font already saved', async () => {
        const faces = [{ url: `${STORAGE}/storage/v1/object/public/organization-fonts/org-1/a.woff2`, weight: '400', style: 'normal' }]
        const { ctx } = world({ ...EMPTY_THEME, fonts: { heading: { source: 'google', family: 'Fraunces', faces } } })
        const theme = await saveOrganizationTheme(ctx, { fonts: { heading: { source: 'google', family: 'Fraunces' } } })
        expect(fetchMock).not.toHaveBeenCalled()
        expect(theme.fonts.heading?.faces).toEqual(faces)
    })

    it('keeps a woff2 file and refuses anything else', async () => {
        const { ctx, uploads } = world()
        const theme = await saveOrganizationTheme(ctx, { fonts: { text: { source: 'file', family: 'Acme', fileName: 'acme.woff2' } } }, { text: new File([WOFF2], 'acme.woff2') })
        expect(uploads).toHaveLength(1)
        expect(theme.fonts.text?.faces?.[0]).toMatchObject({ weight: '100 900', style: 'normal' })
        await expect(saveOrganizationTheme(ctx, { fonts: { text: { source: 'file', family: 'Acme', fileName: 'acme.ttf' } } }, { text: new File(['true'], 'acme.ttf') })).rejects.toMatchObject({ code: 'themeFontFileInvalid' })
    })

    it('asks for the file again when a file font comes without it', async () => {
        await expect(saveOrganizationTheme(world().ctx, { fonts: { text: { source: 'file', family: 'Acme', fileName: 'acme.woff2' } } })).rejects.toMatchObject({ code: 'themeFontFileMissing' })
    })

    it('refuses a value that is not of its kind', async () => {
        await expect(saveOrganizationTheme(world().ctx, { light: { radius: 'red' } })).rejects.toMatchObject({ code: 'themeInvalid' })
    })

    it('stores the CSS as it will be served', async () => {
        const theme = await saveOrganizationTheme(world().ctx, { css: '@import "https://evil.test/a.css";.a{background:url(https://evil.test/x.png)}' })
        expect(theme.css).toBe('.a{background:none}')
    })

    it('goes back to the single color when the theme is empty', async () => {
        const { ctx, written } = world()
        await saveOrganizationTheme(ctx, EMPTY_THEME)
        expect(written).toEqual([{ theme: null }])
    })
})

describe('Google’s answers', () => {
    it('reads the faces of a css2 sheet', () => {
        expect(parseGoogleCss(GOOGLE_CSS).map(face => face.subset)).toEqual(['arabic', 'latin'])
    })

    it('reads the catalog, guarded or not, the most used first', () => {
        const body = JSON.stringify({ familyMetadataList: [{ family: 'Lora', popularity: 9 }, { family: 'Inter', popularity: 1 }, { family: 'Bad"Name', popularity: 2 }] })
        expect(readGoogleCatalog(body)).toEqual(['Inter', 'Lora'])
        expect(readGoogleCatalog(`)]}'\n${body}`)).toEqual(['Inter', 'Lora'])
    })
})
