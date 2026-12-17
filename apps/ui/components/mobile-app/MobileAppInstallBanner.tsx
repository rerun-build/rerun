'use client'

import { track } from '@rerun/analytics/client'
import { isWhiteLabel } from '@rerun/contracts'
import { AppInstallBanner, useAppInstallBanner } from '@rerun/ui/mobile-app'

import { useBrand } from '@/components/brand/BrandProvider'

import { useOfferMobileApp } from './MobileAppNudge'

// On a phone's browser, the row above the whole frame. Under `md` the frame has no padding; above, the
// row takes the padding back to run edge to edge like the frame's own top. Rerun's own app only: an
// organization's phone apps have their own stores, and the bar carries Rerun's logo.
export function MobileAppInstallBanner() {
    const brand = useBrand()
    const offer = useOfferMobileApp() && !isWhiteLabel(brand)
    const banner = useAppInstallBanner(offer)
    if (!banner) return null
    const { os, href, dismiss } = banner
    return (
        <AppInstallBanner
            href={href}
            onInstall={() => {
                track('app_download_clicked', { platform: os, placement: 'install_banner' }, { leavingPage: true })
                dismiss()
            }}
            onDismiss={dismiss}
            newTab
            className="shrink-0 md:-mx-2 md:-mt-2 md:mb-2"
        />
    )
}
