import type { TextDirection } from '@rerun/i18n'
import { ART_VERSION } from '@rerun/emails'
import { z } from 'zod'

import { alertHeadSchema, type AlertHead } from './alert-head'
import { imageQuerySigned, signImageQuery } from './image-signature'

// No 'server-only': the alerts sent from Trigger.dev tasks build this URL too.

export type AlertHeadFrame = {
    dir: TextDirection
    // Only a white label workspace names itself, so its head wears its organization's icon; every
    // other recipient of the same alert shares one address, which the Gmail proxy fetches once.
    workspaceId?: number
}

export type AlertHeadRequest = AlertHead &
    AlertHeadFrame & {
        // The signed query as it was verified, signature included: the capture route hands it on to the
        // render page, which checks it a second time.
        query: string
    }

const SIGNED_PARAMS = ['provider', 'app', 'state', 'dir', 'ws', 'v'] as const

// Every capture starts a browser: only an address our server built is honoured. Sorted so the
// signature does not depend on the order a mail client or a proxy puts the parameters back in.
export function signedAlertHeadQuery(head: AlertHead, { dir, workspaceId }: AlertHeadFrame): string {
    const { subject, state } = alertHeadSchema.parse(head)
    const params = new URLSearchParams({ state, dir, v: ART_VERSION })
    if (subject && 'provider' in subject) params.set('provider', subject.provider)
    if (subject && 'app' in subject) params.set('app', subject.app)
    if (workspaceId !== undefined) params.set('ws', String(z.number().int().positive().parse(workspaceId)))
    params.sort()
    params.set('sig', signImageQuery(params.toString()))
    return params.toString()
}

export function alertHeadUrl(head: AlertHead, frame: AlertHeadFrame, appUrl: string): string {
    return `${appUrl}/og/alert-head?${signedAlertHeadQuery(head, frame)}`
}

// The same head drawn by the hub itself, for the email that leaves before its capture.
export function alertHeadStillUrl(head: AlertHead, frame: AlertHeadFrame, appUrl: string): string {
    return `${appUrl}/email/alert-head?${signedAlertHeadQuery(head, frame)}`
}

const frameSchema = z.object({
    dir: z.enum(['ltr', 'rtl']),
    ws: z.coerce.number().int().positive().optional(),
})

export function readAlertHeadRequest(search: URLSearchParams): AlertHeadRequest | null {
    const signature = search.get('sig')
    if (!signature) return null

    const signed = new URLSearchParams()
    for (const param of SIGNED_PARAMS) {
        const value = search.get(param)
        if (value !== null) signed.set(param, value)
    }
    signed.sort()
    if (!imageQuerySigned(signed.toString(), signature)) return null

    const provider = signed.get('provider')
    const app = signed.get('app')
    if (provider && app) return null
    const head = alertHeadSchema.safeParse({ subject: provider ? { provider } : app ? { app } : null, state: signed.get('state') })
    const frame = frameSchema.safeParse({ dir: signed.get('dir'), ws: signed.get('ws') ?? undefined })
    if (!head.success || !frame.success) return null

    signed.set('sig', signature)
    return { ...head.data, dir: frame.data.dir, workspaceId: frame.data.ws, query: signed.toString() }
}
