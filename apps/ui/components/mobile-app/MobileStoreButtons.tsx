'use client'

import { track } from '@rerun/analytics/client'
import { MOBILE_STORE_URLS, mobileStoreUrl, type MobileOs } from '@rerun/contracts'
import { useIosStore } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { MobileAppDevice } from '@/lib/mobile-app'
import { cn } from '@/lib/utils'

const STORE_MARK = { ios: 'apple', android: 'google' } as const satisfies Record<MobileOs, string>

// A computer shows every store, a phone only its own. Rerun's iPhone app opens TestFlight where the App
// Store does not list it; an agency's links stay its own.
export function MobileStoreButtons({ stores, device, className }: { stores: Partial<Record<MobileOs, string>>; device: MobileAppDevice; className?: string }) {
    const t = useTranslations('layout.mobileApp')
    const iosStore = useIosStore()
    const shown = (device === 'desktop' ? (['ios', 'android'] as const) : [device]).flatMap(os => {
        const url = stores[os]
        if (!url) return []
        const testFlight = os === 'ios' && iosStore === 'testFlight' && url === MOBILE_STORE_URLS.ios
        return [{ os, url: testFlight ? mobileStoreUrl(os, iosStore) : url, label: testFlight ? 'testFlight' : os === 'ios' ? 'appStore' : 'playStore' } as const]
    })
    return (
        <div className={cn('flex flex-wrap gap-2', className)}>
            {shown.map(({ os, url, label }) => (
                <Button key={os} asChild variant={device === 'desktop' ? 'outline' : 'default'} className="min-w-0 flex-1 basis-36">
                    <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => track('app_download_clicked', { platform: os, placement: 'web_app' })}>
                        <ProviderIcon provider={STORE_MARK[os]} className="size-4" />
                        {t(label)}
                    </a>
                </Button>
            ))}
        </div>
    )
}
