import { RERUN_CLOUD } from '@rerun/cloud/edition'

import { DemoAppEntry } from '@/components/demo/DemoAppEntry'
import { DEMO_METADATA, demoOnRerunOnly } from '@/lib/demo/guard.server'

export const metadata = DEMO_METADATA

// The app, for the hero of rerun.build to frame: the real workspace screens on Northwind, a made-up
// agency, with no session and no backend.
export default async function DemoAppPage() {
    await demoOnRerunOnly(RERUN_CLOUD)
    return <DemoAppEntry />
}
