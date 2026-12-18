import { DEFAULT_ROLE_PERMISSIONS, effectivePermissions, FOREMAN_AGENT_ID, type BoardAgent, type Box, type BoxAccessLevel, type PermissionKey, type RolePermissionSource, type WorkspaceRole, type WorkspaceSummary } from '@rerun/contracts'

// The app's copy of the web's rules. They only decide which controls are open: the hub checks every
// write again and answers 403.

// Why a control is closed, as a key of `mobileCoworker.access`: the screen that shows it says it in
// the reader's language.
export type AccessReason = 'boxManage' | 'role' | 'noManagedBox' | 'boxesFailed' | 'noBoxYet'

export const BOX_MANAGE_REASON: AccessReason = 'boxManage'
export const ROLE_REASON: AccessReason = 'role'
export const NO_MANAGED_BOX: AccessReason = 'noManagedBox'

// A hub older than roles sends none, and a copy of the account cached before them has none: both
// meant every member ran the workspace.
export const isAdminRole = (role: WorkspaceRole | undefined): boolean => role !== 'member'

type RoleCopy = Pick<WorkspaceSummary, 'role' | 'permissions' | 'features'>

// What the caller may do in the workspace: the permissions of their role, within the organization's
// switches. A hub older than roles made of permissions sends only `role`: an admin held everything, a
// member what the Member role grants.
export function workspacePermissions(workspace: RoleCopy | null | undefined): ReadonlySet<PermissionKey> {
    return effectivePermissions(roleOf(workspace), workspace?.features)
}

// Admin first: it holds every permission, present and future, not the list of the hub it talks to.
function roleOf(workspace: RoleCopy | null | undefined): RolePermissionSource {
    if (workspace?.role === 'admin') return { kind: 'admin', permissions: null }
    if (workspace?.permissions) return { kind: 'custom', permissions: workspace.permissions }
    return isAdminRole(workspace?.role) ? { kind: 'admin', permissions: null } : { kind: 'default', permissions: DEFAULT_ROLE_PERMISSIONS.member }
}

// An older hub sends no access: every member managed every Box.
export const canManage = (access: BoxAccessLevel | undefined): boolean => access !== 'use'

export const manageReason = (access: BoxAccessLevel | undefined): AccessReason | null => (canManage(access) ? null : BOX_MANAGE_REASON)

export const manageableBoxes = (boxes: readonly Box[]): Box[] => boxes.filter(box => canManage(box.access))

// The Box a new coworker lands in: the one asked for or already picked when it can take one, the first
// that can otherwise.
export function boxForNewCoworker(manageable: readonly Box[], wanted: string | null): string | null {
    if (wanted && manageable.some(box => box.id === wanted)) return wanted
    return manageable[0]?.id ?? null
}

// Why the new coworker sheet offers no form, or null when it can: the role creates coworkers, the Boxes
// are read, and one of them takes a coworker from the caller. Who manages every Box and has none is
// told the workspace has none.
export function newCoworkerBlocker({ failed, manageable, permissions }: { failed: boolean; manageable: readonly Box[] | null; permissions: ReadonlySet<PermissionKey> }): AccessReason | null {
    if (!permissions.has('coworkers.create')) return ROLE_REASON
    if (failed) return 'boxesFailed'
    if (!manageable || manageable.length > 0) return null
    return permissions.has('boxes.manageAll') ? 'noBoxYet' : NO_MANAGED_BOX
}

// The caller's level on a coworker. `known` is false until a copy of the coworker, the phone's or the
// hub's, has said it: an absent level on a known coworker is an older hub, where every member managed.
export type CoworkerAccess = { access: BoxAccessLevel | undefined; known: boolean }

export const UNKNOWN_ACCESS: CoworkerAccess = { access: undefined, known: false }

type AccessSources = { agents?: readonly Pick<BoardAgent, 'id' | 'access'>[] | null; views?: readonly ({ agent: Pick<BoardAgent, 'access'> } | null | undefined)[] }

// What the phone already knows of the caller's level on a coworker, before the hub is asked: the board
// first, then the copies of the coworker, in the order given. The Foreman is everyone's.
export function knownCoworkerAccess(agentId: string, sources: AccessSources): CoworkerAccess {
    if (agentId === FOREMAN_AGENT_ID) return { access: 'manage', known: true }
    const agent = sources.agents?.find(candidate => candidate.id === agentId)
    if (agent) return { access: agent.access, known: true }
    const view = sources.views?.find(candidate => !!candidate)
    return view ? { access: view.agent.access, known: true } : UNKNOWN_ACCESS
}

// How a control that changes the coworker shows: greyed with the reason when the role lacks the
// permission of the gesture (`coworkers.edit` unless told: deleting is `coworkers.delete`, an app
// `apps.connect`, as the hub checks them), greyed with no word until the level is known, greyed with the
// reason when the caller only uses the Box, open otherwise.
export type ManageLock = { locked: boolean; reason: AccessReason | null }

export const OPEN_LOCK: ManageLock = { locked: false, reason: null }

const ROLE_LOCK: ManageLock = { locked: true, reason: ROLE_REASON }

export function manageLock({ access, known }: CoworkerAccess, permissions: ReadonlySet<PermissionKey>, key: PermissionKey = 'coworkers.edit'): ManageLock {
    if (!permissions.has(key)) return ROLE_LOCK
    if (!known) return { locked: true, reason: null }
    return { locked: !canManage(access), reason: manageReason(access) }
}

// What changes the Chief of Staff (its name, its routines, its apps) is for a role that configures it,
// and holds the permission of the gesture, as the hub asks both.
export const foremanManageLock = (permissions: ReadonlySet<PermissionKey>, key: PermissionKey = 'coworkers.edit'): ManageLock => (permissions.has('chiefOfStaff.configure') && permissions.has(key) ? OPEN_LOCK : ROLE_LOCK)

// The model a coworker runs is changed through its Box; the Chief of Staff's stays every member's to
// pick, as the hub has it.
export const modelLock = (agentId: string, access: CoworkerAccess, permissions: ReadonlySet<PermissionKey>): ManageLock => (agentId === FOREMAN_AGENT_ID ? OPEN_LOCK : manageLock(access, permissions))

export const coworkerManageLock = (agentId: string, access: CoworkerAccess, permissions: ReadonlySet<PermissionKey>, key?: PermissionKey): ManageLock => (agentId === FOREMAN_AGENT_ID ? foremanManageLock(permissions, key) : manageLock(access, permissions, key))
