import { actorFromContext } from '@/app/api/_auth/access'
import { finishWelcomeAction } from '@/app/api/_actions/welcome-engine.actions'
import { addPickedAppsToVault } from '@/app/api/_services/vault-install.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { readAnswers, writeAnswers } from '@/lib/foreman/profile'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Closes the onboarding: from here the Chief of Staff on the workspace's machine takes over, and
// owes them its first words. The apps the phone's last question was answered with wait in the Vault,
// "to connect"; filing them never holds the arrival back. A machine not answering yet (the person went
// in before it woke) leaves them to the Chief of Staff's first turn.
export const POST = apiRoute(mobileApi.finishOnboarding, { auth: { permission: 'workspace.settings' } }, async ({ ctx }) => {
    const finished = await finishWelcomeAction()
    if (!finished.ok) throw new ApiError(503, finished)
    const answers = await readAnswers(ctx).catch(err => {
        console.error('[onboarding] the picked apps could not be read', err instanceof Error ? err.message : err)
        return null
    })
    if (!answers?.tools?.length) return
    try {
        await addPickedAppsToVault(answers.tools, actorFromContext(ctx))
    } catch (err) {
        console.error('[onboarding] the picked apps wait for the machine to be filed in the Vault', err instanceof Error ? err.message : err)
        await writeAnswers(ctx, { ...answers, onboarding: { ...answers.onboarding, appsPending: true } }, false).catch(writeErr => console.error('[onboarding] the picked apps were not kept for later', writeErr instanceof Error ? writeErr.message : writeErr))
    }
})
