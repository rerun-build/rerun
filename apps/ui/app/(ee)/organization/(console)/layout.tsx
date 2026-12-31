import { currencyOf } from '@rerun/contracts'
import { Suspense, type ReactNode } from 'react'

import { BrandStyle } from '@/components/brand/BrandStyle'
import { BilledCurrency } from '@/components/layout/WorkspaceCurrency'
import { WorkspaceSwitchLoader } from '@/components/layout/WorkspaceSwitchLoader'
import { ConsoleLoading, ConsoleReturn } from '@/ee/components/organization/ConsoleFrame'
import { ConsoleProvider } from '@/ee/components/organization/ConsoleProvider'
import { billingNoticeOf } from '@/ee/lib/organizations/billing-notice'
import { openConsole, openConsoleOverview, openConsoleViewer } from '@/ee/lib/organizations/console.server'
import { brandOfOrganization } from '@/ee/services/organization-brand.service'
import { organizationRootDomain } from '@/lib/brand/root-domain'

export default async function ConsoleLayout({ children }: { children: ReactNode }) {
    const { supabase, organization, role, userId } = await openConsole()
    const [brand, viewer] = await Promise.all([brandOfOrganization(supabase, organization), openConsoleViewer()])
    const billed = organization.billing === 'stripe' && organization.subscription_status && !organization.ended_at ? currencyOf(organization.billing_currency) : null
    return (
        <>
            <BrandStyle brand={brand} />
            <Suspense fallback={<ConsoleLoading organization={{ name: organization.name, iconUrl: organization.icon_url }} hosted={organizationRootDomain() !== null} />}>
                <ConsoleProvider userId={userId} role={role} suspended={organization.status !== 'active'} billingNotice={billingNoticeOf(organization)} selfBilled={organization.billing === 'stripe'} appsPack={organization.apps_pack !== null} viewer={viewer} brand={brand} overview={openConsoleOverview()}>
                    <BilledCurrency billed={billed}>{children}</BilledCurrency>
                </ConsoleProvider>
            </Suspense>
            <ConsoleReturn />
            <WorkspaceSwitchLoader />
        </>
    )
}
