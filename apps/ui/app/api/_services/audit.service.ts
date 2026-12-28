import 'server-only'

import { AUDIT_TEXT_MAX, CLIENT_HEADER, FOREMAN_AGENT_ID, FOREMAN_DISPLAY_NAME, ORGANIZATION_AUTHOR_ID, clipOnWord, parseClientHeader, type AuditActor, type AuditEvent, type AuditEventInput, type AuditSource } from '@rerun/contracts'
import { headers } from 'next/headers'
import { AsyncLocalStorage } from 'node:async_hooks'

import { requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { listMemberProfiles, resolveWorkspaceIdentities } from '@/app/api/_services/members.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { workspaceBrand } from '@/lib/brand/workspace'
import { EngineRequestError, listAuditEvents, recordAuditEvent } from '@/lib/engine/client'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

// The machine runs an engine from before the audit log: it has no `/audit/events` to read.
export class AuditNotSupportedError extends Error {
    constructor() {
        super('the workspace engine does not keep an audit log yet')
        this.name = 'AuditNotSupportedError'
    }
}

// A coworker, by its row in the app or by its id on the engine.
export type CoworkerRef = { agentId: string } | { engineAgentId: string }

// Who did it: a member, a coworker during its run, the team of the organization that runs the
// workspace (signed by its brand, never by one of its people), an API key no member stands behind,
// or the Rerun team from its back office.
export type AuditBy = { kind: 'member'; userId: string } | ({ kind: 'coworker' } & CoworkerRef) | { kind: 'organization' } | { kind: 'apiKey'; keyId: string; name: string } | { kind: 'rerun' }

// Who did it, known now or once the session is read (`auditByOfCaller`).
export type AuditAuthor = AuditBy | Promise<AuditBy>

// `about`: the coworker the action concerns. Its Box is the event's unless one is named, and its name
// the target unless one is given.
export type AuditEntry = Omit<AuditEventInput, 'actor' | 'source' | 'target'> & { target?: string; about?: CoworkerRef }

// What the door a call came through knows of it: where it came from, and who acts when the actor
// names nobody (the coworker that called the hub, a key with no member behind it).
type AuditCall = { source?: AuditSource; by?: AuditBy }

const auditCall = new AsyncLocalStorage<AuditCall>()

export function withAuditCall<T>(call: AuditCall, run: () => Promise<T>): Promise<T> {
    return auditCall.run({ ...auditCall.getStore(), ...call }, run)
}

// No member behind the call: the coworker it concerns, then whoever the door named. The Rerun team
// only when nothing else is known.
const unnamed = (coworker?: CoworkerRef): AuditBy => (coworker ? { kind: 'coworker', ...coworker } : (auditCall.getStore()?.by ?? { kind: 'rerun' }))

export function auditByOf(actor: Actor, coworker?: CoworkerRef): AuditBy {
    return actor.kind === 'user' ? { kind: 'member', userId: actor.userId } : unnamed(coworker)
}

// The caller of a service whose actor is optional or names only the workspace (a sign-in callback):
// the member signed in, when their session is in that workspace.
export async function auditByOfCaller(actor: Actor | undefined, coworker?: CoworkerRef): Promise<AuditBy> {
    if (actor?.kind === 'user') return auditByOf(actor, coworker)
    try {
        const session = await requireLightSessionActor()
        if (!actor || session.workspaceId === actor.workspaceId) return auditByOf(session, coworker)
    } catch {}
    return unnamed(coworker)
}

const AUDIT_AGENT_COLUMNS = ['id', 'name', 'engine_agent_id', 'space_id'] as const

async function coworkerOf(workspaceId: number, ref: CoworkerRef) {
    if (('agentId' in ref ? ref.agentId : ref.engineAgentId) === FOREMAN_AGENT_ID) return { id: FOREMAN_AGENT_ID, name: FOREMAN_DISPLAY_NAME, box: null }
    const supabase = createServiceRoleClient()
    const filter = 'agentId' in ref ? { id: ref.agentId, workspace_id: workspaceId } : { engine_agent_id: ref.engineAgentId, workspace_id: workspaceId }
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', AUDIT_AGENT_COLUMNS, filter)
    if (!agent) return null
    const { data: space } = agent.space_id ? await selectMaybeSingle(supabase, 'spaces', ['name'] as const, { id: agent.space_id }) : { data: null }
    return { id: agent.engine_agent_id ?? agent.id, name: agent.name, box: space?.name ?? null }
}

async function actorOf(workspaceId: number, by: AuditBy): Promise<AuditActor> {
    if (by.kind === 'rerun') return { kind: 'rerun' }
    if (by.kind === 'apiKey') return { kind: 'apiKey', id: by.keyId, name: by.name }
    if (by.kind === 'organization') return { kind: 'member', id: ORGANIZATION_AUTHOR_ID, name: (await workspaceBrand(workspaceId)).name, email: '' }
    if (by.kind === 'coworker') {
        const coworker = await coworkerOf(workspaceId, by)
        return { kind: 'coworker', id: coworker?.id ?? ('engineAgentId' in by ? by.engineAgentId : by.agentId), name: coworker?.name ?? '' }
    }
    const identity = (await resolveWorkspaceIdentities(createServiceRoleClient(), workspaceId, [by.userId])).get(by.userId)
    return { kind: 'member', id: identity?.id ?? by.userId, name: identity?.name ?? identity?.email ?? '', email: identity?.email ?? '' }
}

// A coworker calls the hub with its engine id, the mobile app names itself, and the rest is the app.
// A call with no request around it (a task) reads as the app too.
export async function auditSourceOfRequest(): Promise<AuditSource> {
    const marked = auditCall.getStore()?.source
    if (marked) return marked
    try {
        const request = await headers()
        if (request.get('x-rerun-agent')) return 'run'
        return parseClientHeader(request.get(CLIENT_HEADER)) ? 'mobile' : 'app'
    } catch {
        return 'app'
    }
}

// A longer text would cost the whole line: the engine refuses it.
const fit = <T extends string | null | undefined>(text: T): T => (typeof text === 'string' ? (clipOnWord(text, AUDIT_TEXT_MAX) as T) : text)

// Never throws and never holds the action back: an engine that does not answer loses the line, and says so in the logs.
export async function recordAudit(workspaceId: number, by: AuditAuthor, { about, target, ...entry }: AuditEntry): Promise<void> {
    try {
        const [source, actor, coworker, conn] = await Promise.all([auditSourceOfRequest(), Promise.resolve(by).then(resolved => actorOf(workspaceId, resolved)), about ? coworkerOf(workspaceId, about) : null, getWorkspaceConnection(workspaceId)])
        const box = entry.box !== undefined ? entry.box : (coworker?.box ?? null)
        await recordAuditEvent(conn, { ...entry, target: fit(target ?? coworker?.name ?? ''), before: fit(entry.before), after: fit(entry.after), box: fit(box), actor, source })
    } catch (err) {
        console.error(`[audit] ${entry.action} not written to the audit log of workspace ${workspaceId}`, err)
    }
}

export type WorkspaceAudit = { events: AuditEvent[]; truncated: boolean }

// The log as the admins read it: a member still in the workspace shows their photo, a coworker its
// face in the app, and a coworker's own action without a Box the one it sits in now.
export async function readWorkspaceAudit(ctx: WorkspaceContext, range: { from: string; to: string }): Promise<WorkspaceAudit> {
    const conn = await getWorkspaceConnection(ctx.workspace.id)
    const supabase = createServiceRoleClient()
    const [log, profiles, { data: agents }, { data: spaces }] = await Promise.all([
        listAuditEvents(conn, range).catch(err => {
            throw err instanceof EngineRequestError && err.status === 404 ? new AuditNotSupportedError() : err
        }),
        listMemberProfiles(ctx),
        selectAll(supabase, 'agents', AUDIT_AGENT_COLUMNS, { workspace_id: ctx.workspace.id }),
        selectAll(supabase, 'spaces', ['id', 'name'] as const, { workspace_id: ctx.workspace.id }),
    ])
    const photos = new Map(profiles.map(profile => [profile.id, profile.avatarUrl]))
    const boxNames = new Map((spaces ?? []).map(space => [space.id, space.name]))
    const byEngineId = new Map((agents ?? []).filter(agent => agent.engine_agent_id).map(agent => [agent.engine_agent_id!, agent]))

    const events = log.events.map((event): AuditEvent => {
        const { actor } = event
        if (actor.kind === 'member') return { ...event, actor: { ...actor, photo: photos.get(actor.id) ?? null } }
        if (actor.kind !== 'coworker') return event
        const agent = byEngineId.get(actor.id)
        if (!agent) return event
        return { ...event, actor: { ...actor, id: agent.id }, box: event.box ?? (agent.space_id ? (boxNames.get(agent.space_id) ?? null) : null) }
    })
    return { events, truncated: log.truncated }
}
