import 'server-only'

import { FULL_ACCESS, canInBox, isPermissionKey, permissionBoxLevel, permissionOpen, type BrainReaderPerson, type PermissionKey } from '@rerun/contracts'

import { MissingPermissionError, actorPermissions, assertAgentAccess, assertSpaceAccess, callableEngineAgentIds, can, managesEveryBox, spaceAccessMap, type AccessedAgent, type Actor, type BoxAccess } from '@/app/api/_auth/access'
import { brainReaderOf } from '@/app/api/_auth/brain-reader'
import { contextPermissions, requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { mintForemanHubToken } from '@/lib/foreman/hub-token'
import type { ErrorCode } from '@/lib/i18n/action-error'
import { FeatureUnavailableError, featuresForActor, workspaceFeaturesOf } from '@/lib/workspace/features.server'

// A permission is the only thing the hub checks (packages/contracts/src/permissions.ts): the
// organization's switches cap it, the role grants it, and a permission of a Box also asks for a level
// of access to that Box.

async function assertOpen(actor: Actor, key: PermissionKey): Promise<void> {
    if (!permissionOpen(await featuresForActor(actor), key)) throw new FeatureUnavailableError()
}

export async function assertPermission(actor: Actor, key: PermissionKey, code?: ErrorCode): Promise<void> {
    await assertOpen(actor, key)
    if (!can(actor, key)) throw new MissingPermissionError(key, code)
}

// The session's context, once its role holds the permission and the organization leaves it open. `code`
// keeps the refusal a screen already shows (`adminOnlyApiKeys`…).
export async function requirePermission(key: PermissionKey, code?: ErrorCode): Promise<WorkspaceContext> {
    const ctx = await requireWorkspaceContext()
    const features = ctx.organizationStaff || !ctx.workspace.organization_id ? FULL_ACCESS : await workspaceFeaturesOf(ctx.workspace.id)
    if (!permissionOpen(features, key)) throw new FeatureUnavailableError()
    if (!contextPermissions(ctx).has(key)) throw new MissingPermissionError(key, code)
    return ctx
}

// The role alone: for a gesture capped by another switch than the ones its permission lists (the routing
// of models stays under `aiProviders`, as before roles).
export function assertRoleHolds(actor: Actor, key: PermissionKey, code?: ErrorCode): void {
    if (!can(actor, key)) throw new MissingPermissionError(key, code)
}

export function contextCan(ctx: Pick<WorkspaceContext, 'role' | 'permissions'>, key: PermissionKey): boolean {
    return contextPermissions(ctx).has(key)
}

function assertInBox(actor: Actor, key: PermissionKey, access: BoxAccess): void {
    if (!canInBox(actorPermissions(actor), key, access)) throw new MissingPermissionError(key)
}

// A permission of a Box once the Box is reached and its access read (a target resolved with its row).
export async function assertPermissionAt(actor: Actor, key: PermissionKey, access: BoxAccess): Promise<void> {
    await assertOpen(actor, key)
    assertInBox(actor, key, access)
}

// A permission of a Box, used in one Box: the Box must be reached at the level the permission asks
// (a Box the actor cannot see does not exist), and the role must hold it.
export async function assertPermissionInSpace(spaceId: string, key: PermissionKey, actor?: Actor): Promise<{ actor: Actor; access: BoxAccess }> {
    const reached = await assertSpaceAccess(spaceId, permissionBoxLevel(key) ?? 'use', actor)
    await assertPermissionAt(reached.actor, key, reached.access)
    return reached
}

export async function assertPermissionOnAgent(agentId: string, key: PermissionKey, actor?: Actor): Promise<{ actor: Actor; access: BoxAccess; agent: AccessedAgent }> {
    const reached = await assertAgentAccess(agentId, permissionBoxLevel(key) ?? 'use', actor)
    await assertPermissionAt(reached.actor, key, reached.access)
    return reached
}

// The Boxes where a permission of a Box passes: none when the role lacks it or the organization switched
// it off, every one when the role manages every Box. `roleOnly`: the switches are not read (a move).
export async function spaceIdsWhereCan(actor: Actor, key: PermissionKey, { roleOnly = false }: { roleOnly?: boolean } = {}): Promise<'all' | Set<string>> {
    if (!can(actor, key) || (!roleOnly && !permissionOpen(await featuresForActor(actor), key))) return new Set()
    if (managesEveryBox(actor)) return 'all'
    const permissions = actorPermissions(actor)
    const map = await spaceAccessMap(actor)
    return new Set([...map].filter(([, access]) => canInBox(permissions, key, access)).map(([id]) => id))
}

// Connecting an app as the workspace (a sign-in a person started and that ends now, an API key, a hub
// tool) asks the Box alone, as before roles: the switches were read where the call came in. A person,
// the workspace limited to one, or the session when no actor is named, asks the permission.
export function appConnectNeed(actor: Actor | undefined): 'manage' | 'apps.connect' {
    return actor?.kind === 'workspace' && !actor.limitedTo ? 'manage' : 'apps.connect'
}

export type PersonRun = { callableAgentIds?: string[]; permissions?: string[]; hubToken?: string; brainReader?: BrainReaderPerson }

// What a run started in someone's name is handed with its message: the coworkers they reach, what their
// role holds once the organization's switches cap it (the engine's own tools, the Brain first, never ask
// the hub), the pages of the Brain they read, and a token the engine hands back on the hub calls of the
// run and of every coworker it calls, so the hub acts as them. The workspace (an API key) is nobody: the
// run keeps the rights of the coworker's Box.
export async function personRunParams(actor: Actor): Promise<PersonRun> {
    const callableAgentIds = await callableEngineAgentIds(actor)
    if (actor.kind !== 'user') return { callableAgentIds }
    const [features, brainReader] = await Promise.all([featuresForActor(actor), brainReaderOf(actor)])
    const permissions = [...actorPermissions(actor)].filter(key => permissionOpen(features, key))
    const hubToken = mintForemanHubToken(actor.workspaceId, actor.userId) ?? undefined
    return { callableAgentIds, permissions, brainReader, ...(hubToken ? { hubToken } : {}) }
}

// The same run, in the Box of the coworker it runs: a permission of a Box the person does not reach at
// its level there is left out, so the engine does not offer what the hub would refuse them.
export function personRunIn(person: PersonRun, access: BoxAccess | undefined): PersonRun {
    if (!person.permissions || !access) return person
    const held = new Set(person.permissions.filter(isPermissionKey))
    return { ...person, permissions: [...held].filter(key => canInBox(held, key, access)) }
}
