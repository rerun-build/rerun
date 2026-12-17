import 'server-only'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { readWelcomeState } from '@/lib/onboarding/welcome.server'
import { routes } from '@/lib/routes'
import { landingUrl } from '@/lib/site'

// Where closing the agency's form leads. An account born on its way to the white label would land on
// the onboarding of its own workspace (the home sends there any workspace never onboarded), so it goes
// back to the page it came from instead.
export async function startExitHref(): Promise<string> {
    const ctx = await requireWorkspaceContext().catch(() => null)
    if (!ctx || ctx.workspace.onboarded_at) return routes.home
    return (await readWelcomeState(ctx)).needed ? landingUrl('/white-label') : routes.home
}
