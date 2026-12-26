import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { Suspense } from 'react'

import { DemoSteps } from '@/ee/components/organization/demo/DemoSteps'
import { demoInvitation } from '@/ee/components/organization/demo/invitation.server'
import { DEMO_METADATA, demoOnRerunOnly } from '@/lib/demo/guard.server'

export const metadata = DEMO_METADATA

type DemoStepsPageProps = { searchParams: Promise<{ step?: string | string[] }> }

// The three steps of rerun.build's white label page, each the console's own page. Only the new client's
// step shows the invitation.
export default async function DemoStepsPage({ searchParams }: DemoStepsPageProps) {
    await demoOnRerunOnly(ORGANIZATIONS_ENABLED)
    const invitation = (await searchParams).step === 'new' ? await demoInvitation() : ''
    return (
        <Suspense>
            <DemoSteps invitation={invitation} />
        </Suspense>
    )
}
