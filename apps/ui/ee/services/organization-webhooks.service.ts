import 'server-only'
import { isOrganizationWebhookEventType, WEBHOOK_MAX_ENDPOINTS } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { AppError } from '@/lib/i18n/action-error'
import { validWebhookEvents, validWebhookName, validWebhookUrl } from '@/lib/webhooks/endpoint-input'
import { generateWebhookSecret, webhookSecretSealer } from '@/lib/webhooks/secret'
import { selectAll, selectCount } from '@/supabase/supabase-helpers'

type EndpointInsert = Database['public']['Tables']['webhook_endpoints']['Insert']

const ENDPOINT_COLUMNS = ['id', 'name', 'url', 'events', 'enabled', 'created_at'] as const

export type OrganizationWebhook = { id: string; name: string; url: string; events: string[]; enabled: boolean; createdAt: string }

type EndpointRow = { id: string; name: string; url: string; events: string[]; enabled: boolean; created_at: string }

const toWebhook = (row: EndpointRow): OrganizationWebhook => ({ id: row.id, name: row.name, url: row.url, events: row.events, enabled: row.enabled, createdAt: row.created_at })

// The webhooks of an organization hear every workspace it runs (lib/webhooks/emit.ts): their deliveries
// go through the same queue, retries and signature as a workspace's.
export async function listOrganizationWebhooks({ supabase, organization }: OrganizationContext): Promise<OrganizationWebhook[]> {
    const { data, error } = await selectAll(supabase, 'webhook_endpoints', ENDPOINT_COLUMNS, { organization_id: organization.id }, { column: 'created_at', ascending: true })
    if (error) throw new Error(error.message)
    return (data ?? []).map(toWebhook)
}

// The secret is answered once here; the console shows it again to an owner.
export async function createOrganizationWebhook(ctx: OrganizationContext, input: { name: string; url: string; events: string[] }): Promise<OrganizationWebhook & { secret: string }> {
    const { data: count, error: countError } = await selectCount(ctx.supabase, 'webhook_endpoints', { organization_id: ctx.organization.id })
    if (countError) throw new Error(countError.message)
    if ((count ?? 0) >= WEBHOOK_MAX_ENDPOINTS) throw new AppError('tooManyOrganizationWebhooks', { max: WEBHOOK_MAX_ENDPOINTS })

    const secret = generateWebhookSecret()
    const row: EndpointInsert = {
        organization_id: ctx.organization.id,
        name: validWebhookName(input.name),
        url: await validWebhookUrl(input.url),
        events: validWebhookEvents(input.events, isOrganizationWebhookEventType),
        secret_sealed: webhookSecretSealer.seal(secret),
        created_by: ctx.userId,
    }
    const { data, error } = await ctx.supabase.from('webhook_endpoints').insert<EndpointInsert>(row).select('id, name, url, events, enabled, created_at').single()
    if (error || !data) throw new AppError('saveWebhookFailed')
    return { ...toWebhook(data), secret }
}

export async function deleteOrganizationWebhook({ supabase, organization }: OrganizationContext, webhookId: string): Promise<void> {
    const { data, error } = await supabase.from('webhook_endpoints').delete().eq('id', webhookId).eq('organization_id', organization.id).select('id')
    if (error) throw new Error(error.message)
    if ((data ?? []).length === 0) throw new AppError('webhookNotFound')
}
