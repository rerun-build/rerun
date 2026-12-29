import { MICROS_PER_CREDIT, normalizeHex } from '@rerun/contracts'
import { z } from 'zod'

import { normalizeHostname } from '@/ee/lib/organizations/hostname'
import { cutLastLineAt } from '@/lib/text-cuts'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

import type { BrandFields } from './types'

const emailSchema = z.email()

export function isEmail(value: string): boolean {
    return emailSchema.safeParse(value).success
}

// As the database holds it: written `https://`, which a parser also reads out of `HTTPS://x` or `https:x`.
export function isHttpsUrl(value: string): boolean {
    return value.startsWith('https://') && URL.canParse(value)
}

// What can be moved out of a balance: whole credits, so a fraction is never promised. A balance of
// 9.6 moves 9, and the console says 9 wherever a move is offered.
export const wholeCredits = (micros: number): number => Math.floor(micros / MICROS_PER_CREDIT)

// Whole credits, whatever a person types between the digits. Null while nothing usable is there.
export function readCredits(value: string): number | null {
    const digits = value.replace(/\D/g, '').slice(0, 9)
    return digits ? Number(digits) : null
}

export type HostnameReading = { hostname: string; problem: 'invalid' | 'apex' | null }

// An address pasted from a browser is read as its domain. A CNAME cannot sit on a bare domain, except
// where it sits one label under it (`apex`: a pages domain, `*.acme-pages.com`).
export function readHostname(value: string, { apex = false }: { apex?: boolean } = {}): HostnameReading {
    const hostname = cutLastLineAt(value.trim().toLowerCase().replace(/^https?:\/\//, ''), /[/?#:]/).replace(/\.$/, '')
    const name = normalizeHostname(hostname)
    if (!name) return { hostname, problem: 'invalid' }
    return { hostname: name, problem: !apex && name.split('.').length < 3 ? 'apex' : null }
}

export const BRAND_NAME_MAX = 40
export const BRAND_NAME_REFUSED = '{ } < > # |'

export type BrandProblem = 'nameInvalid' | 'colorInvalid' | 'emailInvalid' | 'urlInvalid'

export function brandProblems(fields: BrandFields): Partial<Record<keyof BrandFields, BrandProblem>> {
    const name = fields.name.trim()
    const problems: Partial<Record<keyof BrandFields, BrandProblem>> = {}
    if (!name || name.length > BRAND_NAME_MAX || /[{}<>#|\p{Cc}]/u.test(name)) problems.name = 'nameInvalid'
    if (fields.color && !normalizeHex(fields.color)) problems.color = 'colorInvalid'
    if (fields.supportEmail && !isEmail(fields.supportEmail.trim())) problems.supportEmail = 'emailInvalid'
    for (const key of ['docsUrl', 'termsUrl', 'privacyUrl', 'billingUrl'] as const) if (fields[key] && !isHttpsUrl(fields[key].trim())) problems[key] = 'urlInvalid'
    return problems
}

// The coworker and sign-in pictures of the Brand page. Its icon and full logo take LOGO_ACCEPT, a vector included.
export const BRAND_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp'
export const BRAND_ICON_MIN = 512

export type IconProblem = { kind: 'type' | 'notSquare' | 'tooSmall' | 'tooLarge' | 'unreadable'; width: number; height: number }

export function iconProblem(file: { type: string; size: number }, width: number, height: number): IconProblem | null {
    const problem = (kind: IconProblem['kind']) => ({ kind, width, height })
    if (!LOGO_ACCEPT.split(',').includes(file.type)) return problem('type')
    if (file.size > LOGO_MAX_BYTES) return problem('tooLarge')
    if (width !== height) return problem('notSquare')
    if (!isVector(file) && width < BRAND_ICON_MIN) return problem('tooSmall')
    return null
}

const isVector = (file: { type: string }) => file.type === 'image/svg+xml'

// createImageBitmap reads no vector. An <img> does, and runs nothing it holds. A vector without a size of its
// own may read as 0 × 0: a square then, which the server measures.
async function measure(file: File): Promise<{ width: number; height: number }> {
    if (!isVector(file)) return createImageBitmap(file)
    const url = URL.createObjectURL(file)
    try {
        const image = new Image()
        image.src = url
        await image.decode()
        return { width: image.naturalWidth, height: image.naturalHeight }
    } finally {
        URL.revokeObjectURL(url)
    }
}

export async function readIcon(file: File): Promise<IconProblem | null> {
    const unread = iconProblem(file, BRAND_ICON_MIN, BRAND_ICON_MIN)
    if (unread) return unread
    try {
        const { width, height } = await measure(file)
        return iconProblem(file, width, height)
    } catch {
        return { kind: 'unreadable', width: 0, height: 0 }
    }
}

// A coworker image is cut to its centred square by the server: only its kind and its weight matter.
// `accept`: what a full logo takes, kept whole and drawn from a vector too.
export function coworkerImageProblem(file: { type: string; size: number }, accept: string = BRAND_IMAGE_ACCEPT): 'type' | 'tooLarge' | null {
    if (!accept.split(',').includes(file.type)) return 'type'
    return file.size > LOGO_MAX_BYTES ? 'tooLarge' : null
}
