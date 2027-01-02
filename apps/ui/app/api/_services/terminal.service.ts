import 'server-only'
import { terminalKind, type EngineTerminal, type TerminalTarget } from '@rerun/contracts'

import { memberActor } from '@/app/api/_auth/access'
import { assertPermission } from '@/app/api/_auth/permissions'
import { auditSourceOfRequest, recordAudit, withAuditCall } from '@/app/api/_services/audit.service'
import { workspaceSocket } from '@/app/api/_services/desktop.service'
import { resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { assertActorManagesComputer } from '@/app/api/_services/remote-computer-items.service'
import { supportsTerminal } from '@/lib/engine/client'
import { mintTerminalTicket } from '@/lib/engine/engine-ticket'
import { mintTerminalGrant, readTerminalGrant } from '@/lib/engine/terminal-grant'
import { AppError } from '@/lib/i18n/action-error'
import { assertActorFeature } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

const AUTHOR_MAX_CHARS = 200

// The machine is a permission of its role, and closed with the computer of the coworkers, whose files it
// holds; a computer is the person's who linked it, and of whoever manages the computers.
// Throws an AppError for a refusal, anything else for an answer that could not be read.
async function assertMayOpen(workspaceId: number, personId: string, target: TerminalTarget): Promise<void> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'workspace_members', ['user_id'] as const, { user_id: personId, workspace_id: workspaceId })
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('terminalNotAllowed')
    const actor = await memberActor(workspaceId, personId)
    if (!actor) throw new Error('the membership could not be read')
    if (target.kind === 'machine') {
        await assertPermission(actor, 'workspace.machine')
        return assertActorFeature(actor, 'computer')
    }
    await assertActorManagesComputer(actor, target.computerId)
}

// The socket of one terminal, good for a minute and one opening.
export async function terminalSocketUrl(workspaceId: number, person: { id: string; anonymous: boolean }, target: TerminalTarget): Promise<string> {
    if (person.anonymous) throw new AppError('terminalNotAllowed')
    await assertMayOpen(workspaceId, person.id, target)
    const grant = mintTerminalGrant({ workspaceId, personId: person.id, target, source: await auditSourceOfRequest() })
    if (!grant) throw new AppError('terminalNeedsSecret')
    const { conn, socketBase } = await workspaceSocket(workspaceId, { supports: target.kind === 'machine' ? supportsTerminal : undefined, needsUpdate: 'terminalNeedsUpdate', notHereYet: 'terminalNotHereYet' })
    return `${socketBase}?ticket=${encodeURIComponent(mintTerminalTicket(conn.apiKey ?? '', grant))}`
}

async function computerName(workspaceId: number, computerId: string): Promise<string> {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'remote_computers', ['name'] as const, { id: computerId, workspace_id: workspaceId })
    if (error) console.error('[terminal] could not read the name of a computer for the audit log', error.message)
    return data?.name ?? computerId
}

// What the engine asks before it opens a terminal, then every minute. The shells are written to the audit
// log as they open; a job only watched is not, nor is anything typed.
export async function confirmTerminal(workspaceId: number, raw: string, opening: boolean): Promise<EngineTerminal> {
    const grant = readTerminalGrant(raw, { opening })
    if (!grant || grant.workspaceId !== workspaceId) return { allowed: false }
    const { personId, target, source } = grant
    try {
        await assertMayOpen(workspaceId, personId, target)
    } catch (err) {
        if (err instanceof AppError) return { allowed: false }
        throw err
    }
    if (!opening) return { allowed: true, target, author: '' }
    const person = (await resolveWorkspaceIdentities(createServiceRoleClient(), workspaceId, [personId])).get(personId)
    if (terminalKind(target) === 'shell') {
        const where = target.kind === 'machine' ? 'the workspace machine' : await computerName(workspaceId, target.computerId)
        void withAuditCall({ source }, () => recordAudit(workspaceId, { kind: 'member', userId: personId }, { action: 'terminalOpened', target: where }))
    }
    return { allowed: true, target, author: (person?.name ?? person?.email ?? '').slice(0, AUTHOR_MAX_CHARS) }
}
