import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { readSharedCoworker } from '@/app/api/_services/coworker-share.service'
import { BrandProvider } from '@/components/brand/BrandProvider'
import { CoworkerShareGone, CoworkerSharePage } from '@/components/coworker-share/CoworkerSharePage'
import { RERUN_BRAND } from '@rerun/contracts'
import { workspaceAppUrl, workspaceBrand } from '@/lib/brand/workspace'
import { getAppOrigin } from '@/lib/app-origin'
import { landingUrl } from '@/lib/site'

// The public page of a coworker a member chose to share. Once taken down, it says so and still
// offers to hire one.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params
    const shared = await readSharedCoworker(slug)
    if (!shared) return { robots: { index: false, follow: false } }

    const [t, brand, origin] = await Promise.all([getTranslations('coworkerShare.page'), workspaceBrand(shared.workspaceId), workspaceAppUrl(shared.workspaceId)])
    const title = t('title', { name: shared.stats.name })
    const description = t('kicker', { owner: shared.stats.owner })
    const url = `${origin}/c/${slug}`
    const image = `${origin}/og/coworker-share/${slug}`

    return {
        metadataBase: new URL(origin),
        title: { absolute: title },
        description,
        robots: { index: false, follow: false },
        openGraph: { type: 'website', siteName: brand.name, title, description, url, images: [{ url: image, width: 1200, height: 630 }] },
        twitter: { card: 'summary_large_image', title, description, images: [image] },
    }
}

export default async function CoworkerSharePublicPage({ params }: Props) {
    const { slug } = await params
    const shared = await readSharedCoworker(slug)
    if (!shared) {
        const origin = await getAppOrigin()
        return (
            <BrandProvider brand={RERUN_BRAND}>
                <CoworkerShareGone signUpHref={`${origin}/auth`} homeHref={landingUrl('/')} />
            </BrandProvider>
        )
    }
    const [brand, origin] = await Promise.all([workspaceBrand(shared.workspaceId), workspaceAppUrl(shared.workspaceId)])
    // The month the page offers comes through the sharer's own link, when they have one.
    const signUpHref = shared.referralCode ? `${origin}/i/${shared.referralCode}` : `${origin}/auth`
    const homeHref = brand.organizationId ? origin : landingUrl('/')
    return (
        <BrandProvider brand={brand}>
            <CoworkerSharePage stats={shared.stats} signUpHref={signUpHref} homeHref={homeHref} offersMonth={shared.referralCode !== null} />
        </BrandProvider>
    )
}
