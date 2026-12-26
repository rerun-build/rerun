import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { notFound } from 'next/navigation'

import { BRAND } from '@/ee/components/organization/demo/fixtures'
import { PreviewScreen } from '@/ee/components/organization/preview/PreviewScreen'
import { PREVIEW_SURFACES } from '@/ee/lib/organizations/console-routes'
import { DEMO_METADATA, demoOnRerunOnly } from '@/lib/demo/guard.server'

export const metadata = DEMO_METADATA

type PreviewPageProps = { params: Promise<{ surface: string }>; searchParams: Promise<{ theme?: string | string[] }> }

// The brand's previews of the console's demo: the app's own preview screen, worn by the make-believe agency.
export default async function DemoPreviewPage({ params, searchParams }: PreviewPageProps) {
    await demoOnRerunOnly(ORGANIZATIONS_ENABLED)
    const asked = (await params).surface
    const surface = PREVIEW_SURFACES.find(candidate => candidate === asked)
    if (!surface) notFound()
    return <PreviewScreen surface={surface} theme={(await searchParams).theme === 'dark' ? 'dark' : 'light'} brand={BRAND} />
}
