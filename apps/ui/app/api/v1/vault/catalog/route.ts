import { getCatalogCopy } from '@/app/api/_services/catalog-copy.service'
import { vaultCatalog } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { callerLocale } from '@/app/api/v1/_lib/caller-locale'
import { clientConnectsPaidApp } from '@/app/api/v1/_lib/legacy-client'
import { withCatalogCopy } from '@/app/api/v1/_lib/service-view'
import { mobileApi, type VaultCatalogAppView } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The whole catalog the Vault adds from, read once and searched on the phone. A paid app is connected on
// its own screen, which only the builds that have one get: the others keep the app it replaced, if any.
export const GET = apiRoute(mobileApi.browseVaultCatalog, { auth: 'member' }, async ({ req, ctx }) => {
    const apps = await vaultCatalog(ctx.workspace.id, { connects: app => clientConnectsPaidApp(req, app) })
    const copy = await getCatalogCopy(apps.map(app => app.slug))
    const locale = callerLocale(req, ctx)
    return apps.map((app): VaultCatalogAppView => {
        const view = withCatalogCopy({ slug: app.slug, name: app.name, category: app.category, summary: app.summary, icon: app.icon, multiInstance: app.multiInstance, thirdParty: app.thirdParty, authMethods: app.authMethods }, copy.get(app.slug), locale)
        return { ...view, can: view.can ?? '', featuredRank: view.featuredRank ?? null, ...(app.paidApp ? { paidApp: app.paidApp } : {}), ...(app.usagePrice ? { usagePrice: app.usagePrice } : {}), ...(app.needsTeamActivation ? { needsTeamActivation: true } : {}) }
    })
})
