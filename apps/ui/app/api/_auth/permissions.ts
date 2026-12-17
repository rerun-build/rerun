import 'server-only'

import { FULL_ACCESS, canInBox, permissionBoxLevel, permissionOpen, type PermissionKey } from '@rerun/contracts'

import { MissingPermissionError, actorPermissions, assertAgentAccess, assertSpaceAccess, callableEngineAgentIds, can, managesEveryBox, spaceAccessMap, type AccessedAgent, type Actor, type BoxAccess } from '@/app/api/_auth/access'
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
// it off, every one when the role manages every Box.
export async function spaceIdsWhereCan(actor: Actor, key: PermissionKey): Promise<'all' | Set<string>> {
    if (!can(actor, key) || !permissionOpen(await featuresForActor(actor), key)) return new Set()
    if (managesEveryBox(actor)) return 'all'
    const permissions = actorPermissions(actor)
    const map = await spaceAccessMap(actor)
    return new Set([...map].filter(([, access]) => canInBox(permissions, key, access)).map(([id]) => id))
}

export type PersonRun = { callableAgentIds?: string[]; permissions?: string[]; hubToken?: string }

// What a run started in someone's name is handed with its message: the coworkers they reach, what their
// role holds once the organization's switches are read, and a token the engine hands back on the hub
// calls of the run and of every coworker it calls, so the hub acts as them. The workspace (an API key)
// is nobody: the run keeps the rights of the coworker's Box.
export async function personRunParams(actor: Actor): Promise<PersonRun> {
    if (actor.kind !== 'user') return { callableAgentIds: await callableEngineAgentIds(actor) }
    const [callableAgentIds, features] = await Promise.all([callableEngineAgentIds(actor), featuresForActor(actor)])
    const permissions = [...actorPermissions(actor)].filter(key => permissionOpen(features, key))
    const hubToken = mintForemanHubToken(actor.workspaceId, actor.userId) ?? undefined
    return { callableAgentIds, permissions, ...(hubToken ? { hubToken } : {}) }
}
