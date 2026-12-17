import { WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX } from '@rerun/contracts'

import { internalPath } from '@/lib/auth/internal-path'

import { START_PATH } from './console-routes'

// What the landing's price card offered the agency, read back from the `next` the sign-in carries.
export type AgencyOffer = { workspaces: number; trial: boolean }

export const DEFAULT_START_WORKSPACES = WHITE_LABEL_MIN_WORKSPACES * 2

export const clampWorkspaces = (count: number) => Math.min(WHITE_LABEL_SELF_SERVE_MAX, Math.max(WHITE_LABEL_MIN_WORKSPACES, Math.round(count) || WHITE_LABEL_MIN_WORKSPACES))

export function agencyOfferOf(next: string | null | undefined): AgencyOffer | null {
    const path = internalPath(next, '')
    if (!path) return null
    const url = new URL(path, 'http://next.invalid')
    if (url.pathname !== START_PATH) return null
    return { workspaces: clampWorkspaces(Number(url.searchParams.get('workspaces')) || DEFAULT_START_WORKSPACES), trial: url.searchParams.get('trial') !== '0' }
}
