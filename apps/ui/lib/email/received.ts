import 'server-only'

import { z } from 'zod'

// A mail Resend received on the coworkers' domain. Its webhook carries only who and what; the body,
// the headers and how the sender's domain vouched for it are read here, with the API key the mailer
// already sends with. The SDK the app runs predates receiving.

const RESEND_API = 'https://api.resend.com'
const READ_TIMEOUT_MS = 15_000

const verdictSchema = z.string().nullish()

const receivedEmailSchema = z.object({
    id: z.string(),
    from: z.string(),
    to: z.array(z.string()).nullish(),
    cc: z.array(z.string()).nullish(),
    reply_to: z.array(z.string()).nullish(),
    subject: z.string().nullish(),
    text: z.string().nullish(),
    html: z.string().nullish(),
    message_id: z.string().nullish(),
    headers: z.record(z.string(), z.unknown()).nullish(),
    authentication: z.object({ spf: verdictSchema, dkim: verdictSchema, dmarc: verdictSchema }).nullish(),
})

const attachmentSchema = z.object({
    id: z.string(),
    filename: z.string().nullish(),
    size: z.number().nullish(),
    content_type: z.string().nullish(),
    content_disposition: z.string().nullish(),
    download_url: z.string(),
})

const attachmentListSchema = z.object({ data: z.array(attachmentSchema), has_more: z.boolean().nullish() })

export type ReceivedEmail = {
    id: string
    from: string
    to: string[]
    cc: string[]
    replyTo: string[]
    subject: string
    text: string | null
    html: string | null
    messageId: string | null
    // Lowercased names, each value as one string.
    headers: Record<string, string>
    // DMARC passed: the From's own domain vouched for the mail, so the sender is who it says.
    senderVerified: boolean
}

export type ReceivedAttachment = { id: string; name: string; size: number | null; contentType: string | null; inline: boolean; downloadUrl: string }

class ReceivedEmailError extends Error {}

async function readResend(path: string): Promise<unknown> {
    const key = process.env.RESEND_API_KEY
    if (!key) throw new ReceivedEmailError('RESEND_API_KEY is not set')
    const res = await fetch(`${RESEND_API}${path}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
    if (!res.ok) throw new ReceivedEmailError(`Resend answered ${res.status} for ${path}`)
    return res.json()
}

// Resend hands some headers back JSON-encoded (a Date comes as `"2026-12-15T11:29:25.000Z"`, quotes
// included): those are read as the value they encode.
function headerText(value: unknown): string | null {
    if (Array.isArray(value)) return value.map(headerText).filter(item => item !== null).join(', ') || null
    if (typeof value !== 'string') return null
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
        try {
            const decoded: unknown = JSON.parse(value)
            if (typeof decoded === 'string') return decoded
        } catch {
            return value
        }
    }
    return value
}

export async function readReceivedEmail(id: string): Promise<ReceivedEmail> {
    const email = receivedEmailSchema.parse(await readResend(`/emails/receiving/${encodeURIComponent(id)}`))
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(email.headers ?? {})) {
        const text = headerText(value)
        if (text !== null) headers[name.toLowerCase()] = text
    }
    return {
        id: email.id,
        from: email.from,
        to: email.to ?? [],
        cc: email.cc ?? [],
        replyTo: email.reply_to ?? [],
        subject: email.subject ?? '',
        text: email.text ?? null,
        html: email.html ?? null,
        messageId: email.message_id ?? headers['message-id'] ?? null,
        headers,
        senderVerified: email.authentication?.dmarc === 'pass',
    }
}

export async function listReceivedAttachments(id: string): Promise<ReceivedAttachment[]> {
    const list = attachmentListSchema.parse(await readResend(`/emails/receiving/${encodeURIComponent(id)}/attachments?limit=100`))
    return list.data.map(item => ({
        id: item.id,
        name: item.filename || 'attachment',
        size: item.size ?? null,
        contentType: item.content_type ?? null,
        inline: item.content_disposition?.toLowerCase() === 'inline',
        downloadUrl: item.download_url,
    }))
}
