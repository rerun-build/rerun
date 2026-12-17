import 'server-only'

import { FULL_ACCESS, canInBox, permissionBoxLevel, permissionOpen, type PermissionKey } from '@rerun/contracts'

import { MissingPermissionError, actorPermissions, assertAgentAccess, assertSpaceAccess, can, type AccessedAgent, type Actor, type BoxAccess } from '@/app/api/_auth/access'
import { contextPermissions, requireWorkspaceContext, type WorkspaceContext } from '@/app/api/_auth/ownership'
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

// A permission of a Box, used in one Box: the Box must be reached at the level the permission asks
// (a Box the actor cannot see does not exist), and the role must hold it.
export async function assertPermissionInSpace(spaceId: string, key: PermissionKey, actor?: Actor): Promise<{ actor: Actor; access: BoxAccess }> {
    const reached = await assertSpaceAccess(spaceId, permissionBoxLevel(key) ?? 'use', actor)
    await assertOpen(reached.actor, key)
    assertInBox(reached.actor, key, reached.access)
    return reached
}

export async function assertPermissionOnAgent(agentId: string, key: PermissionKey, actor?: Actor): Promise<{ actor: Actor; access: BoxAccess; agent: AccessedAgent }> {
    const reached = await assertAgentAccess(agentId, permissionBoxLevel(key) ?? 'use', actor)
    await assertOpen(reached.actor, key)
    assertInBox(reached.actor, key, reached.access)
    return reached
}
