import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { Suspense } from 'react'

import { DemoSteps } from '@/ee/components/organization/demo/DemoSteps'
import { DEMO_METADATA, demoOnRerunOnly } from '@/lib/demo/guard.server'

export const metadata = DEMO_METADATA

// The three steps of rerun.build's white label page, each the console's own page.
export default async function DemoStepsPage() {
    await demoOnRerunOnly(ORGANIZATIONS_ENABLED)
    return (
        <Suspense>
            <DemoSteps />
        </Suspense>
    )
}
