import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { z } from 'zod'

import { keepVisible, visibleAgentIds } from '@/app/api/_auth/access'
import { listWorkspaceEmailSettings, workspaceReceivesMail } from '@/lib/email/coworker-address'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { mcpArg, parseArgs } from '@/lib/mcp/args'
import { DEFAULT_RECEIVED_EMAILS, MAX_RECEIVED_EMAILS } from '@/lib/mcp/email-tools'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { listReceivedEmails } from '../received-emails.service'
import type { AccountToolHandler } from './context'

const NO_ADDRESSES = 'The coworkers of this workspace have no email address.'
const NEVER_KEPT = 'Emails that were ignored (a sender set to be ignored, an automatic reply, an address that is off) are kept nowhere, so they are not listed.'

const receivedEmailsArgs = z.object({ agentId: mcpArg.string(), limit: mcpArg.clamped(DEFAULT_RECEIVED_EMAILS, MAX_RECEIVED_EMAILS), before: mcpArg.string() })

export const emailTools: Record<string, AccountToolHandler> = {
    list_email_settings: async ({ actor, workspaceId }) => {
        const supabase = createServiceRoleClient()
        const [settings, workspaceReceives, visible, hasChiefOfStaff] = await Promise.all([listWorkspaceEmailSettings(supabase, workspaceId), workspaceReceivesMail(supabase, workspaceId), visibleAgentIds(actor), workspaceHasChiefOfStaff(workspaceId)])
        if (!settings) return { coworkers: [], note: NO_ADDRESSES }
        const listed = keepVisible(settings, visible, coworker => coworker.rowId).filter(coworker => hasChiefOfStaff || coworker.agentId !== FOREMAN_AGENT_ID)
        return { workspaceReceives, coworkers: listed.map(({ rowId: _rowId, disabled, ...coworker }) => ({ ...coworker, ...(disabled ? { disabled } : {}) })) }
    },
    list_received_emails: async ({ actor, args }) => {
        const received = await listReceivedEmails(actor, parseArgs(receivedEmailsArgs, args))
        return { ...received, note: NEVER_KEPT }
    },
}
