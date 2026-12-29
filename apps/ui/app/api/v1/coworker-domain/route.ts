import { coworkerDomainView, readCoworkerDomainPage } from '@/app/api/_services/coworker-domain.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppError } from '@/lib/i18n/action-error'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The Email page of the mobile settings, read only: the domain is added on the web.
export const GET = apiRoute(mobileApi.getCoworkerDomain, { auth: { permission: 'workspace.settings' } }, async ({ ctx }) => {
    try {
        return coworkerDomainView(await readCoworkerDomainPage(ctx.workspace))
    } catch (err) {
        if (err instanceof AppError && err.code === 'emailDomainsUnavailable') throw new ApiError(404, err.message)
        throw err
    }
})
