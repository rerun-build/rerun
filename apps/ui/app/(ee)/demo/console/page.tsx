import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { Suspense } from 'react'

import { DemoConsole } from '@/ee/components/organization/demo/DemoConsole'
import { demoInvitation } from '@/ee/components/organization/demo/invitation.server'
import { googleFontCatalog } from '@/ee/services/organization-theme.service'
import { DEMO_METADATA, demoOnRerunOnly } from '@/lib/demo/guard.server'

export const metadata = DEMO_METADATA

// The organization console, for rerun.build to frame: its own views on a make-believe agency, no session.
export default async function DemoConsolePage() {
    await demoOnRerunOnly(ORGANIZATIONS_ENABLED)
    const [invitation, fontCatalog] = await Promise.all([demoInvitation(), googleFontCatalog()])
    return (
        <Suspense>
            <DemoConsole invitation={invitation} fontCatalog={fontCatalog} />
        </Suspense>
    )
}
