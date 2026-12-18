import { actorFromContext } from '@/app/api/_auth/access'
import { setVaultEntryCoworkers, shareVaultEntry } from '@/app/api/_services/vault.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// "Who can use it?": every coworker (an admin's choice), or some switched on or off.
export const POST = apiRoute(mobileApi.setVaultEntryAccess, { auth: 'member' }, async ({ ctx, params, body }) => {
    const actor = actorFromContext(ctx)
    if ('everyone' in body) await shareVaultEntry(params.id, body.everyone, actor)
    else await setVaultEntryCoworkers(params.id, body.agentIds, body.on, actor)
})
