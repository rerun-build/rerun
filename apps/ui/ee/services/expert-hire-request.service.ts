import 'server-only'
import { sendExpertHireRequestEmail } from '@/app/api/_services/email.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { tellOwners } from './organization-billing-notices.service'

const HOUR_MS = 3_600_000

// The form is open to anyone, so a flood stops reaching the inbox of a customer. What is over the
// limit still waits in the admin.
export const HOURLY_EMAILS_PER_EXPERT = 20

export type HireRequestOutcome = 'sent' | 'failed' | 'missing' | 'unlinked' | 'limited' | 'unreachable'

// A visitor's request, emailed to the owners of the organization the profile belongs to. The visitor
// is the reply-to, so an answer goes straight to them.
export async function emailExpertHireRequest(requestId: string): Promise<HireRequestOutcome> {
    const supabase = createServiceRoleClient()
    const { data: request, error } = await selectMaybeSingle(supabase, 'expert_hire_requests', ['expert_id', 'name', 'email', 'company_url', 'message', 'created_at'] as const, { id: requestId })
    if (error) throw new Error(error.message)
    if (!request) return 'missing'

    const anHourBefore = new Date(Date.parse(request.created_at) - HOUR_MS).toISOString()
    const [expert, recent] = await Promise.all([
        selectMaybeSingle(supabase, 'experts', ['name', 'organization_id'] as const, { id: request.expert_id }),
        selectCount(supabase, 'expert_hire_requests', { expert_id: request.expert_id, created_at: { gt: anHourBefore, lte: request.created_at } }),
    ])
    if (expert.error) throw new Error(expert.error.message)
    if (recent.error) throw new Error(recent.error.message)
    if (!expert.data?.organization_id) return 'unlinked'
    if ((recent.data ?? 0) > HOURLY_EMAILS_PER_EXPERT) return 'limited'

    const { name: expertName, organization_id: organizationId } = expert.data
    // It goes in the subject: one line, whatever was typed in the form.
    const visitorName = request.name.replace(/\s+/g, ' ').slice(0, 80)
    let written = 0
    const reached = await tellOwners(supabase, organizationId, owner => {
        written += 1
        return sendExpertHireRequestEmail({
            to: owner.email,
            expertName,
            visitorName,
            visitorEmail: request.email,
            companyUrl: request.company_url ?? undefined,
            message: request.message,
            locale: owner.locale,
        })
    })
    if (written === 0) return 'unreachable'
    return reached ? 'sent' : 'failed'
}
