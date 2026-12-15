import { requireLightSessionActor, type Actor } from '@/app/api/_auth/access'
import { checkAllAgentsHealth } from '@/app/api/_services/gateway.service'
import { serverTiming, withServerTiming } from '@/lib/perf/server-timing'
import { getSessionIdentity } from '@/supabase/session/getServerSession'

// The board's health poll. A route rather than a server action: actions from one page run one after
// the other, and a poll every ten seconds sat in front of everything the panel asked for. Outside
// /api/v1 on purpose, so the middleware keeps refreshing the session it reads.
export async function GET(): Promise<Response> {
    const timing = serverTiming()
    let actor: Actor
    try {
        actor = await timing.measure('auth', requireLightSessionActor())
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const health = await timing.measure('engine', checkAllAgentsHealth(actor))
    return withServerTiming(Response.json(health), timing, (await getSessionIdentity())?.email)
}
