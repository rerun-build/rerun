import { AuthorizationError } from '@/app/api/_auth/errors'
import type { OrganizationContext } from '@/ee/services/organization-context.service'

// A suspended organization still reads its console, and changes nothing.
export function assertWritable(ctx: OrganizationContext): void {
    if (ctx.organization.status !== 'active') throw new AuthorizationError('organizationSuspended')
}
