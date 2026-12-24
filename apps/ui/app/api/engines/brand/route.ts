import { engineBrandOf } from '@rerun/contracts'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { workspaceBrand } from '@/lib/brand/workspace'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

// The brand a machine runs under, asked with its engine key, which names the workspace.
export const dynamic = 'force-dynamic'

export async function GET(req: Request): Promise<Response> {
    const header = req.headers.get('authorization') ?? ''
    const engine = await authenticateEngineToken(header.startsWith('Bearer ') ? header.slice(7) : '')
    if (!engine) return new Response('Unauthorized', { status: 401 })
    const [brand, chiefOfStaff, features] = await Promise.all([workspaceBrand(engine.workspaceId), workspaceHasChiefOfStaff(engine.workspaceId), workspaceFeaturesOf(engine.workspaceId)])
    // An organization may hide the setup without a brand of its own.
    return Response.json({ ...engineBrandOf(brand, { chiefOfStaff }), ...(features.coworkerConfig === 'hidden' ? { privateSetup: true } : {}) })
}
