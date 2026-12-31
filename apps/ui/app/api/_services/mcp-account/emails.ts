import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { keepVisible, visibleAgentIds } from '@/app/api/_auth/access'
import { listWorkspaceEmailSettings, workspaceReceivesMail } from '@/lib/email/coworker-address'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import type { AccountToolHandler } from './context'

const NO_ADDRESSES = 'The coworkers of this workspace have no email address.'

export const emailTools: Record<string, AccountToolHandler> = {
    list_email_settings: async ({ actor, workspaceId }) => {
        const supabase = createServiceRoleClient()
        const [settings, workspaceReceives, visible, hasChiefOfStaff] = await Promise.all([listWorkspaceEmailSettings(supabase, workspaceId), workspaceReceivesMail(supabase, workspaceId), visibleAgentIds(actor), workspaceHasChiefOfStaff(workspaceId)])
        if (!settings) return { coworkers: [], note: NO_ADDRESSES }
        const listed = keepVisible(settings, visible, coworker => coworker.rowId).filter(coworker => hasChiefOfStaff || coworker.agentId !== FOREMAN_AGENT_ID)
        return { workspaceReceives, coworkers: listed.map(({ rowId: _rowId, disabled, ...coworker }) => ({ ...coworker, ...(disabled ? { disabled } : {}) })) }
    },
}
