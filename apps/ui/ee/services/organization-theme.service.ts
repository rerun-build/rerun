import 'server-only'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { EMPTY_THEME, THEME_FONT_FILE_MAX_BYTES, THEME_FONT_ROLES, isEmptyTheme, isThemeFontFamily, organizationThemeSchema, type OrganizationTheme, type ThemeFont, type ThemeFontFace, type ThemeFontRole } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import { keeper } from '@/ee/lib/organizations/keeper'
import { forgetOrganizationBrands, storedTheme, themeVersion } from '@/ee/services/organization-brand.service'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { GOOGLE_WEIGHTS, googleFontsCssUrl } from '@/lib/brand/google-fonts'
import { sanitizeThemeCss, storageUrlCheck, themeCss } from '@/lib/brand/theme-css'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
// The files of the agency's own fonts, picked in the editor and not saved yet.
export type ThemeFontFiles = Partial<Record<ThemeFontRole, File>>

const FONT_BUCKET = 'organization-fonts'
const IMMUTABLE_CACHE_CONTROL = '31536000'
const WOFF2_SIGNATURE = 'wOF2'
// Google answers woff2 to a browser that says it reads them, and a list of files per alphabet.
const GOOGLE_FONTS_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
// Arabic and Hebrew keep the app's own faces, which have every letter of theirs.
const COPIED_SUBSETS = new Set(['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext', 'vietnamese'])
const FETCH_TIMEOUT_MS = 15_000

export const allowedThemeUrl = storageUrlCheck(process.env.NEXT_PUBLIC_SUPABASE_URL)

export function loadOrganizationTheme({ organization }: OrganizationContext): OrganizationTheme {
    return storedTheme(organization.theme) ?? EMPTY_THEME
}

// What the editor and the API both write. A Google font is copied to Rerun's storage on the way, a
// file of the agency's own is checked and kept there: no client of theirs ever calls a third party.
export async function saveOrganizationTheme({ supabase, organization }: OrganizationContext, input: unknown, files: ThemeFontFiles = {}): Promise<OrganizationTheme> {
    const parsed = organizationThemeSchema.safeParse(input)
    if (!parsed.success) throw new AppError('themeInvalid')
    const saved = storedTheme(organization.theme) ?? EMPTY_THEME

    const fonts: OrganizationTheme['fonts'] = {}
    for (const role of THEME_FONT_ROLES) {
        const font = parsed.data.fonts[role]
        if (font) fonts[role] = await hostFont(supabase, organization.id, font, saved.fonts[role], files[role])
    }
    // Stored as it will be served, so the editor shows what was dropped.
    const theme: OrganizationTheme = { ...parsed.data, fonts, css: sanitizeThemeCss(parsed.data.css, allowedThemeUrl) }

    const { error } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ theme: isEmptyTheme(theme) ? null : theme })
        .eq('id', organization.id)
    if (error) throw new Error(error.message)
    forgetOrganizationBrands()
    forgetServedThemes()
    return theme
}

async function hostFont(supabase: Client, organizationId: string, font: ThemeFont, saved: ThemeFont | undefined, file: File | undefined): Promise<ThemeFont> {
    if (font.source === 'google') {
        const kept = saved?.source === 'google' && saved.family === font.family && saved.faces?.length ? saved.faces : null
        return { source: 'google', family: font.family, faces: kept ?? (await copyGoogleFont(supabase, organizationId, font.family)) }
    }
    if (file) return { source: 'file', family: font.family, fileName: file.name, faces: [await hostFontFile(supabase, organizationId, file)] }
    if (saved?.source === 'file' && saved.fileName === font.fileName && saved.faces?.length) return { ...font, faces: saved.faces }
    throw new AppError('themeFontFileMissing')
}

async function hostFontFile(supabase: Client, organizationId: string, file: File): Promise<ThemeFontFace> {
    if (file.size > THEME_FONT_FILE_MAX_BYTES) throw new AppError('themeFontFileTooLarge', { max: THEME_FONT_FILE_MAX_BYTES / (1024 * 1024) })
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!isWoff2(bytes)) throw new AppError('themeFontFileInvalid')
    return { url: await storeFont(supabase, organizationId, bytes), weight: '100 900', style: 'normal' }
}

function isWoff2(bytes: Uint8Array): boolean {
    return new TextDecoder().decode(bytes.slice(0, 4)) === WOFF2_SIGNATURE
}

// Named after its content: the same file saved twice is one file, and its address never changes.
async function storeFont(supabase: Client, organizationId: string, bytes: Uint8Array): Promise<string> {
    await supabase.storage.createBucket(FONT_BUCKET, { public: true, fileSizeLimit: THEME_FONT_FILE_MAX_BYTES, allowedMimeTypes: ['font/woff2'] }).catch(() => {})
    const path = `${organizationId}/${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.woff2`
    const { error } = await supabase.storage.from(FONT_BUCKET).upload(path, bytes, { contentType: 'font/woff2', cacheControl: IMMUTABLE_CACHE_CONTROL, upsert: true })
    if (error) throw new Error(error.message)
    return supabase.storage.from(FONT_BUCKET).getPublicUrl(path).data.publicUrl
}

type GoogleFace = { subset: string; url: string; weight: string; style: 'normal' | 'italic'; unicodeRange?: string }

async function copyGoogleFont(supabase: Client, organizationId: string, family: string): Promise<ThemeFontFace[]> {
    const faces = (await readGoogleFaces(family)).filter(face => COPIED_SUBSETS.has(face.subset))
    if (faces.length === 0) throw new AppError('themeFontNotFound', { family })
    // A variable family answers one file for every weight: it is copied once.
    const copies = new Map<string, Promise<string>>()
    const copy = (url: string) => {
        if (!copies.has(url))
            copies.set(
                url,
                fetchBytes(url).then(bytes => {
                    if (!isWoff2(bytes)) throw new AppError('themeFontNotFound', { family })
                    return storeFont(supabase, organizationId, bytes)
                }),
            )
        return copies.get(url)!
    }
    return Promise.all(faces.map(async ({ url, weight, style, unicodeRange }) => ({ url: await copy(url), weight, style, ...(unicodeRange ? { unicodeRange } : {}) })))
}

async function readGoogleFaces(family: string): Promise<GoogleFace[]> {
    for (const weights of GOOGLE_WEIGHTS) {
        const response = await fetch(googleFontsCssUrl(family, weights), {
            headers: { 'User-Agent': GOOGLE_FONTS_USER_AGENT },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        })
        if (response.ok) return parseGoogleCss(await response.text())
    }
    throw new AppError('themeFontNotFound', { family })
}

// `/* latin */ @font-face { font-style: normal; font-weight: 400; src: url(...) format('woff2'); unicode-range: ...; }`
export function parseGoogleCss(css: string): GoogleFace[] {
    const faces: GoogleFace[] = []
    for (const [, subset, body] of css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
        const url = body.match(/src:\s*url\(([^)]+)\)\s*format\(['"]woff2['"]\)/)?.[1]
        const weight = body.match(/font-weight:\s*(\d{3}(?: \d{3})?)/)?.[1]
        const style = body.match(/font-style:\s*(normal|italic)/)?.[1] as GoogleFace['style'] | undefined
        const unicodeRange = body.match(/unicode-range:\s*([^;]+)/)?.[1]?.trim()
        if (url?.startsWith('https://fonts.gstatic.com/') && weight && style) faces.push({ subset, url, weight, style, ...(unicodeRange ? { unicodeRange } : {}) })
    }
    return faces
}

async function fetchBytes(url: string): Promise<Uint8Array> {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) throw new Error(`Could not copy ${url}: ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
}

const CATALOG_KEPT_MS = 24 * 60 * 60 * 1000
const CATALOG_TIMEOUT_MS = 5_000
// What the picker offers when Google cannot be read.
const FALLBACK_CATALOG = ['Inter', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins', 'Nunito', 'Work Sans', 'DM Sans', 'Manrope', 'Plus Jakarta Sans', 'Outfit', 'Space Grotesk', 'Playfair Display', 'Fraunces', 'Lora', 'Merriweather', 'IBM Plex Sans', 'Source Sans 3', 'JetBrains Mono', 'Fira Code', 'IBM Plex Mono', 'Space Mono', 'Geist Mono']
let catalog: { families: string[]; until: number } | null = null

type GoogleCatalog = { familyMetadataList?: { family: string; popularity?: number }[] }

// The families Google offers, the most used first.
export async function googleFontCatalog(): Promise<string[]> {
    if (catalog && catalog.until > Date.now()) return catalog.families
    const families = await fetch('https://fonts.google.com/metadata/fonts', { signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS) })
        .then(response => (response.ok ? response.text() : ''))
        .then(text => readGoogleCatalog(text))
        .catch(() => [])
    catalog = { families: families.length ? families : FALLBACK_CATALOG, until: Date.now() + (families.length ? CATALOG_KEPT_MS : 60_000) }
    return catalog.families
}

// The list Google answers, once guarded by a `)]}'` line before its JSON.
export function readGoogleCatalog(text: string): string[] {
    const body = JSON.parse(text.replace(/^\)\]\}'\s*/, '') || '{}') as GoogleCatalog
    return (body.familyMetadataList ?? [])
        .toSorted((a, b) => (a.popularity ?? Infinity) - (b.popularity ?? Infinity))
        .map(({ family }) => family)
        .filter(isThemeFontFamily)
}

const servedThemes = keeper(readServedTheme)

function forgetServedThemes(): void {
    servedThemes.forget()
}

// The stylesheet of an organization's clients, null when it has no theme.
export async function servedThemeCss(organizationId: string): Promise<{ css: string; version: string } | null> {
    return servedThemes.get(organizationId)
}

async function readServedTheme(organizationId: string): Promise<{ css: string; version: string } | null> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'organizations', ['theme'] as const, { id: organizationId })
    if (error) throw new Error(`Could not read the theme of organization ${organizationId}: ${error.message}`)
    const theme = storedTheme(data?.theme)
    return theme && { css: themeCss(theme, { allowedUrl: allowedThemeUrl }), version: themeVersion(theme) }
}
