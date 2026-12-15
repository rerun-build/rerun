import { Webhook } from 'standardwebhooks'
import { z } from 'zod'
import { handleReceivedEmail } from '@/app/api/_services/coworker-email-inbound.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// Resend's `email.received`: a mail reached the coworkers' domain (COWORKER_EMAIL_DOMAIN). Resend signs
// with Svix, whose scheme is Standard Webhooks under `svix-*` header names. An error answer makes it
// deliver again; what already reached its coworker is not run twice.
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const receivedSchema = z.object({
    type: z.string(),
    data: z
        .object({
            email_id: z.string(),
            to: z.array(z.string()).nullish(),
            cc: z.array(z.string()).nullish(),
            received_for: z.array(z.string()).nullish(),
        })
        .passthrough()
        .nullish(),
})

function standardHeaders(headers: Headers): Record<string, string> {
    const out = Object.fromEntries(headers)
    for (const name of ['id', 'timestamp', 'signature']) {
        const svix = headers.get(`svix-${name}`)
        if (svix && !out[`webhook-${name}`]) out[`webhook-${name}`] = svix
    }
    return out
}

export async function POST(req: Request) {
    const secret = process.env.RESEND_WEBHOOK_SECRET
    if (!secret) return Response.json({ error: 'RESEND_WEBHOOK_SECRET is not set' }, { status: 500 })

    let event: z.infer<typeof receivedSchema>
    try {
        event = receivedSchema.parse(new Webhook(secret).verify(await req.text(), standardHeaders(req.headers)))
    } catch {
        return Response.json({ error: 'Invalid signature' }, { status: 400 })
    }
    if (event.type !== 'email.received' || !event.data) return Response.json({ received: true })

    try {
        const { failed } = await handleReceivedEmail(createServiceRoleClient(), event.data)
        return failed ? Response.json({ error: 'Not delivered to every coworker' }, { status: 500 }) : Response.json({ received: true })
    } catch (err) {
        console.error('[coworker-email] mail not handled', err instanceof Error ? err.message : err)
        return Response.json({ error: 'Not handled' }, { status: 500 })
    }
}
