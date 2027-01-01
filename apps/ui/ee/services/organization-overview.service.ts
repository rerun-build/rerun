import 'server-only'
import type { OrganizationSetup } from '@/ee/lib/organizations/setup'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { reserveBalanceMicros } from '@/ee/services/organization-credit.service'
import { loadOrganizationSetup } from '@/ee/services/organization-setup.service'
import { listOrganizationWorkspaces, type OrganizationWorkspaceSummary } from '@/ee/services/organization-workspaces.service'

// `setup` null for a Member: the steps are an Admin's.
export type OrganizationOverview = { workspaces: OrganizationWorkspaceSummary[]; maxWorkspaces: number; reserveMicros: number; setup: OrganizationSetup | null }

// What every page of the console shows: its workspaces, what is left to give them, and what is left to set up.
export async function loadOrganizationOverview(ctx: OrganizationContext): Promise<OrganizationOverview> {
    const [workspaces, reserveMicros] = await Promise.all([listOrganizationWorkspaces(ctx), reserveBalanceMicros(ctx.supabase, ctx.organization.id)])
    return { workspaces, maxWorkspaces: ctx.organization.max_workspaces, reserveMicros, setup: ctx.role === 'owner' ? await loadOrganizationSetup(ctx, workspaces) : null }
}
