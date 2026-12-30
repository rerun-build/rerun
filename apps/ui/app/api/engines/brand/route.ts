import { engineBrandOf } from '@rerun/contracts'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { workspaceBrand } from '@/lib/brand/workspace'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

// The brand a machine runs under, asked with its engine key, which names the workspace. The machine is
// also told what the organization closed for its client: the coworkers run for the client, so the
// access of the organization's own team never opens anything here.
export const dynamic = 'force-dynamic'

export async function GET(req: Request): Promise<Response> {
    const header = req.headers.get('authorization') ?? ''
    const engine = await authenticateEngineToken(header.startsWith('Bearer ') ? header.slice(7) : '')
    if (!engine) return new Response('Unauthorized', { status: 401 })
    const [brand, chiefOfStaff, features] = await Promise.all([workspaceBrand(engine.workspaceId), workspaceHasChiefOfStaff(engine.workspaceId), workspaceFeaturesOf(engine.workspaceId)])
    // An organization may close these without a brand of its own.
    return Response.json({
        ...engineBrandOf(brand, { chiefOfStaff }),
        ...(features.coworkerConfig === 'hidden' ? { privateSetup: true } : {}),
        ...(features.routines ? {} : { routines: false }),
        ...(features.triggers ? {} : { triggers: false }),
        ...(features.credits ? {} : { credits: false }),
    })
}
