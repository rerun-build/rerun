import 'server-only'
import { deterministicUuid } from '@rerun/analytics/server'
import { isWhiteLabel, mapWithConcurrency, systemActionOf, type SystemMessage, type SystemMessageAction } from '@rerun/contracts'
import { toJson } from '@rerun/db/json'
import { DEFAULT_LOCALE, type Locale } from '@rerun/i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { hasOpenRouterKey } from '@/lib/ai/openrouter'
import { workspaceBrand } from '@/lib/brand/workspace'
import { contentSourceHash } from '@/lib/i18n/content-translation'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { translateContent } from '@/lib/i18n/translate-content'
import { selectWaitingSystemMessages, SYSTEM_MESSAGE_EVENT, SYSTEM_MESSAGE_REASON, type SystemMessageMetadata } from '@/lib/notifications/system-message'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { inBatches, selectInBatches, selectMany } from '@/supabase/supabase-helpers'

import { pushWorkspaceNotice } from './push.service'

type Client = SupabaseClient<Database>
type NotificationInsert = Database['public']['Tables']['notifications']['Insert']
type NotificationUpdate = Database['public']['Tables']['notifications']['Update']

/** Written in English, the language it is translated from. */
export type SystemMessageContent = { title: string; message: string; action: SystemMessageAction | null }

/** Someone the message is for, in a workspace it concerns. The same person may come with several. */
export type SystemMessageTarget = { userId: string; workspaceId: number }

export type SystemMessageAudience = {
    /** Who still has to get it, once each, in the most recently active of their workspaces. */
    recipients: SystemMessageTarget[]
    /** People who got this very message before. */
    alreadyTold: number
    /** People only reachable in a workspace under an organization's brand, which Rerun never writes to. */
    whiteLabel: number
}

const LOOKUPS_AT_ONCE = 8

/** The key of a message written by hand: the same words sent again are the same message. */
export function systemMessageKey({ title, message, action }: SystemMessageContent): string {
    return `message:${contentSourceHash([title, message, action])}`
}

const rowIdOf = (key: string, userId: string) => deterministicUuid(`system-message:${key}:${userId}`)

async function brandedWorkspaces(workspaceIds: number[]): Promise<Set<number>> {
    const branded = await mapWithConcurrency(workspaceIds, LOOKUPS_AT_ONCE, async id => isWhiteLabel(await workspaceBrand(id)))
    return new Set(workspaceIds.filter((_, index) => branded[index]))
}

async function lastActivity(supabase: Client, workspaceIds: number[]): Promise<Map<number, string>> {
    const { data, error } = await selectInBatches(workspaceIds, batch => selectMany(supabase, 'workspaces', ['id', 'last_active_at'] as const, { id: batch }))
    if (error || !data) throw new Error('workspaces not read', { cause: error })
    return new Map(data.map(row => [row.id, row.last_active_at ?? '']))
}

/** Who a message would reach, and who it leaves out: what the sender reads before sending. */
export async function systemMessageAudience(supabase: Client, key: string, targets: SystemMessageTarget[]): Promise<SystemMessageAudience> {
    const workspaceIds = [...new Set(targets.map(target => target.workspaceId))]
    const [branded, activeAt] = await Promise.all([brandedWorkspaces(workspaceIds), lastActivity(supabase, workspaceIds)])

    const chosen = new Map<string, number>()
    for (const { userId, workspaceId } of targets) {
        if (branded.has(workspaceId)) continue
        const current = chosen.get(userId)
        if (current === undefined || (activeAt.get(workspaceId) ?? '') > (activeAt.get(current) ?? '')) chosen.set(userId, workspaceId)
    }

    const { data: stored, error } = await selectInBatches([...chosen.keys()].map(userId => rowIdOf(key, userId)), batch => selectMany(supabase, 'notifications', ['id'] as const, { id: batch }))
    if (error || !stored) throw new Error('notifications not read', { cause: error })
    const told = new Set(stored.map(row => row.id))
    const recipients = [...chosen].flatMap(([userId, workspaceId]) => (told.has(rowIdOf(key, userId)) ? [] : [{ userId, workspaceId }]))
    return { recipients, alreadyTold: chosen.size - recipients.length, whiteLabel: new Set(targets.map(target => target.userId)).size - chosen.size }
}

const translationSchema = z.object({ title: z.string(), message: z.string(), action: z.string() })

async function translateMessage(content: SystemMessageContent, locale: Locale): Promise<SystemMessageContent | null> {
    const translated = await translateContent({
        tag: 'system-message',
        locale,
        brief: language => `You translate a short message the team of Rerun, a SaaS product where AI coworkers do work for a team, sends to one of its users, from English to ${language}. The person reads it inside the app, in their interface language.`,
        rules: 'The title stays one short line, with the capitalization titles take in the target language. The message is plain text: keep its line breaks. action is the label of a button, a few words, empty when there is none. Say exactly what the English says, nothing more.',
        schema: translationSchema,
        content: { title: content.title, message: content.message, action: content.action?.label ?? '' },
        problemOf: ({ title, message, action }) => (!title.trim() || !message.trim() ? 'empty text' : content.action && !action.trim() ? 'empty button' : null),
    })
    return translated && { title: translated.title.trim(), message: translated.message.trim(), action: content.action && { ...content.action, label: translated.action.trim() } }
}

export type SystemMessageSend = {
    key: string
    content: SystemMessageContent
    targets: SystemMessageTarget[]
    /** Each person reads it in the language of their app. */
    translate: boolean
    /** Rings their phones too. */
    push: boolean
}

export type SystemMessageSent = {
    sent: number
    alreadyTold: number
    whiteLabel: number
    /** People whose phone rang, 0 without `push`. */
    rung: number
    /** The languages it could not be written in, whose readers got the English. */
    untranslated: Locale[]
}

/**
 * Leaves a message in the inbox of each person, where it waits until they close it or act on it. The id of
 * a row comes from the message and the person, so sending it again, or resuming a send that stopped
 * halfway, only reaches those who never got it.
 */
export async function sendSystemMessage(supabase: Client, { key, content, targets, translate, push }: SystemMessageSend): Promise<SystemMessageSent> {
    if (content.action && !systemActionOf(content.action)) throw new Error('This button opens nothing')
    const { recipients, alreadyTold, whiteLabel } = await systemMessageAudience(supabase, key, targets)

    const locales = await mapWithConcurrency(recipients, LOOKUPS_AT_ONCE, async ({ userId, workspaceId }) => (translate ? recipientLocale(supabase, userId, workspaceId) : DEFAULT_LOCALE))
    const wanted = [...new Set(locales)].filter(locale => locale !== DEFAULT_LOCALE)
    const translations = new Map(hasOpenRouterKey() ? await Promise.all(wanted.map(async locale => [locale, await translateMessage(content, locale)] as const)) : [])

    const now = new Date().toISOString()
    const letters = recipients.map((recipient, index) => ({ ...recipient, id: rowIdOf(key, recipient.userId), text: translations.get(locales[index]) ?? content }))
    let sent = 0
    let rung = 0
    for (const batch of inBatches(letters)) {
        // Someone else may be sending the same message: only the rows this call wrote come back.
        const { data, error } = await supabase
            .from('notifications')
            .upsert<NotificationInsert>(
                batch.map(({ id, userId, workspaceId, text }) => {
                    const metadata: SystemMessageMetadata = { key, title: text.title, action: text.action }
                    return { id, workspace_id: workspaceId, event: SYSTEM_MESSAGE_EVENT, kind: 'info', message: text.message, metadata: toJson(metadata), recipients: toJson({ [userId]: SYSTEM_MESSAGE_REASON }), notified_at: now }
                }),
                { onConflict: 'id', ignoreDuplicates: true },
            )
            .select('id')
        if (error) throw new Error(`${sent} of ${letters.length} messages sent, then: ${error.message}`)
        sent += data.length
        if (!push) continue
        const written = new Set(data.map(row => row.id))
        const rang = await mapWithConcurrency(batch.filter(({ id }) => written.has(id)), LOOKUPS_AT_ONCE, ({ userId, workspaceId, text }) => pushWorkspaceNotice(supabase, { workspaceId, userId, title: text.title, body: text.message, kind: 'system' }))
        rung += rang.filter(Boolean).length
    }
    return { sent, alreadyTold: alreadyTold + letters.length - sent, whiteLabel, rung, untranslated: wanted.filter(locale => !translations.get(locale)) }
}

/** The caller's messages still waiting in this workspace, newest first, as the app's inbox lists them. */
export async function listSystemMessages(ctx: WorkspaceContext): Promise<SystemMessage[]> {
    const { data, error } = await selectWaitingSystemMessages(ctx.supabase, ctx.workspace.id, ctx.userId)
    if (error) throw error
    return data ?? []
}

/** The messages `userId` closed or acted on leave their inbox, on every device. Someone else's is never touched. */
export async function markSystemMessagesRead(userId: string, workspaceId: number, ids: string[]): Promise<void> {
    if (ids.length === 0) return
    const { error } = await createServiceRoleClient()
        .from('notifications')
        .update<NotificationUpdate>({ read_at: new Date().toISOString() })
        .eq('workspace_id', workspaceId)
        .eq('event', SYSTEM_MESSAGE_EVENT)
        .is('read_at', null)
        .contains('recipients', { [userId]: SYSTEM_MESSAGE_REASON })
        .in('id', ids)
    if (error) throw new Error(error.message)
}
