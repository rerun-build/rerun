import { themeFontSchema, type Brand, type OrganizationTheme } from '@rerun/contracts'
import { z } from 'zod'

// What a preview wears of the brand being edited, and of the theme when the theme editor sends one.
export type BrandDraft = Pick<Brand, 'name' | 'iconUrl' | 'color' | 'supportEmail'> & { theme?: OrganizationTheme }

// A value being typed may not be valid yet: `themeCss` leaves it out, the rest of the draft still shows.
const sideSchema = z.record(z.string(), z.string())
const themeSchema = z.object({ light: sideSchema, dark: sideSchema, fonts: z.object({ text: themeFontSchema.optional(), heading: themeFontSchema.optional(), code: themeFontSchema.optional() }), css: z.string() })

const draftSchema = z.object({ type: z.literal('organization-brand-draft'), draft: z.object({ name: z.string(), iconUrl: z.string().nullable(), color: z.string().nullable(), supportEmail: z.string().nullable(), theme: themeSchema.optional() }) })

export const draftMessage = (draft: BrandDraft) => ({ type: 'organization-brand-draft', draft }) as const

export function readDraftMessage(data: unknown): BrandDraft | null {
    const parsed = draftSchema.safeParse(data)
    return parsed.success ? (parsed.data.draft as BrandDraft) : null
}

export const PREVIEW_READY = { type: 'organization-preview-ready' } as const

export const isPreviewReady = (data: unknown) => (data as { type?: unknown } | null)?.type === PREVIEW_READY.type
