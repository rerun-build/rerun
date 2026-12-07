import type { OrganizationTemplateReach } from '@rerun/contracts'

export const ORGANIZATION_REACH_COLUMNS = ['organization_id', 'organization_reach', 'organization_workspace_ids'] as const

export type OrganizationReachRow = { organization_id: string | null; organization_reach: string | null; organization_workspace_ids: number[] }

// Who looks at the library: a workspace, its organization if it has one, and whether the person is of
// that organization's team, who sees and installs all of its templates.
export type TemplateViewer = { workspaceId: number; organizationId: string | null; organizationStaff: boolean }

// `liveWorkspaceIds`: the workspaces the organization still has. A deleted one stays in the stored list,
// so it is dropped here; with none left, only the team installs it, which is what `internal` says.
export function reachOfRow(row: OrganizationReachRow, liveWorkspaceIds?: ReadonlySet<number>): OrganizationTemplateReach {
    if (row.organization_reach === 'all') return { kind: 'all' }
    if (row.organization_reach === 'chosen') {
        const workspaceIds = liveWorkspaceIds ? row.organization_workspace_ids.filter(id => liveWorkspaceIds.has(id)) : row.organization_workspace_ids
        if (workspaceIds.length > 0) return { kind: 'chosen', workspaceIds }
    }
    return { kind: 'internal' }
}

export function reachToRow(reach: OrganizationTemplateReach): Pick<OrganizationReachRow, 'organization_reach' | 'organization_workspace_ids'> {
    return { organization_reach: reach.kind, organization_workspace_ids: reach.kind === 'chosen' ? [...new Set(reach.workspaceIds)] : [] }
}

// A template of Rerun reaches everyone (its own rules decide the rest); a template of an organization
// never leaves it, and inside it only reaches the workspaces it is offered to.
export function templateReaches(row: OrganizationReachRow, viewer: TemplateViewer): boolean {
    if (!row.organization_id) return true
    if (row.organization_id !== viewer.organizationId) return false
    if (viewer.organizationStaff) return true
    const reach = reachOfRow(row)
    return reach.kind === 'all' || (reach.kind === 'chosen' && reach.workspaceIds.includes(viewer.workspaceId))
}
