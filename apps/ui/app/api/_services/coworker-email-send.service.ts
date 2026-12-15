import 'server-only'

import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { z } from 'zod'
import { claimQuota } from '@/lib/apps/connections'
import { dayKey } from '@/lib/apps/quotas'
import { ensureCoworkerAddress } from '@/lib/email/coworker-address'
import { getResendClient, redirectDelivery } from '@/lib/email/client'
import { senderName } from '@/lib/email/sender'
import { ensureForemanAgentRow } from '@/lib/foreman/agent-row'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// A coworker writes from its own address: a new mail, or an answer in the thread of one it received.
// What it sends is its own doing, under its own name, never a member's.

const MAX_EMAIL_RECIPIENTS = 20
const DAILY_EMAIL_SEND_LIMIT = 100
const MAX_SUBJECT = 300
const MAX_TEXT = 100_000
// A Message-ID as mail writes it: one `<…@…>`, nothing a header could be split on.
const MESSAGE_ID = /^<[^<>\s@]+@[^<>\s@]+>$/

const messageIdSchema = z.string().trim().regex(MESSAGE_ID, 'a Message-ID like <abc@example.com>')

const emailSendSchema = z.object({
    to: z.array(z.string().trim().email()).min(1),
    cc: z.array(z.string().trim().email()).default([]),
    subject: z.string().trim().min(1).max(MAX_SUBJECT),
    text: z.string().min(1).max(MAX_TEXT),
    inReplyTo: messageIdSchema.optional(),
    references: z.string().trim().max(4000).optional(),
})

class EmailSendRefusal extends Error {}

function threadHeaders(inReplyTo: string | undefined, references: string | undefined): Record<string, string> {
    if (!inReplyTo) return {}
    const earlier = (references ?? '').split(/\s+/).filter(id => MESSAGE_ID.test(id) && id !== inReplyTo)
    return { 'In-Reply-To': inReplyTo, References: [...earlier, inReplyTo].join(' ') }
}

function replySubject(subject: string, replying: boolean): string {
    return replying && !/^re:/i.test(subject) ? `Re: ${subject}` : subject
}

export async function sendCoworkerEmail(agentId: string, workspaceId: number, rawArgs: Record<string, unknown>): Promise<{ sent: true; id: string | null; from: string; to: string[]; cc: string[] }> {
    const parsed = emailSendSchema.safeParse(rawArgs)
    if (!parsed.success) throw new EmailSendRefusal(`Invalid email: ${parsed.error.issues.map(issue => `${issue.path.join('.') || 'args'} ${issue.message}`).join('; ')}`)
    const args = parsed.data
    const recipients = [...new Set([...args.to, ...args.cc].map(address => address.toLowerCase()))]
    if (recipients.length > MAX_EMAIL_RECIPIENTS) throw new EmailSendRefusal(`At most ${MAX_EMAIL_RECIPIENTS} recipients, to and cc together.`)

    const resend = getResendClient()
    const supabase = createServiceRoleClient()
    const rowId = agentId === FOREMAN_AGENT_ID ? await ensureForemanAgentRow(supabase, workspaceId) : agentId
    const email = resend ? await ensureCoworkerAddress(supabase, rowId) : null
    if (!resend || !email) throw new EmailSendRefusal('Email is not turned on for this workspace: you have no address to write from.')
    if (!(await claimQuota(supabase, `agent:${rowId}`, 'email_send', [dayKey(new Date())], [DAILY_EMAIL_SEND_LIMIT]))) throw new EmailSendRefusal(`You already sent ${DAILY_EMAIL_SEND_LIMIT} emails today. Try again tomorrow.`)

    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['name'] as const, { id: rowId })
    const name = senderName(agent?.name ?? '')
    const from = name ? `"${name}" <${email.address}>` : email.address
    const subject = replySubject(args.subject, !!args.inReplyTo)
    // On a copy of production every mail goes to one inbox, as the rest of the mailer does.
    const redirected = redirectDelivery(args.to.join(', '), subject)
    const to = redirected.to === args.to.join(', ') ? args.to : [redirected.to]
    const { data, error } = await resend.emails.send({
        from,
        to,
        ...(to === args.to && args.cc.length ? { cc: args.cc } : {}),
        subject: redirected.subject,
        text: args.text,
        headers: threadHeaders(args.inReplyTo, args.references),
    })
    if (error) throw new Error(`The email could not be sent: ${error.message}`)
    return { sent: true, id: data?.id ?? null, from: email.address, to: args.to, cc: args.cc }
}
