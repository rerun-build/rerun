'use client'

import { track } from '@rerun/analytics/client'
import { MOBILE_STORE_URLS, type MobileOs } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import type { MobileAppDevice } from '@/lib/mobile-app'
import { cn } from '@/lib/utils'

const STORE_MARK = { ios: 'apple', android: 'google' } as const satisfies Record<MobileOs, string>
const STORE_LABEL = { ios: 'appStore', android: 'playStore' } as const satisfies Record<MobileOs, string>

// A computer shows both stores, a phone only its own.
export function MobileStoreButtons({ device, className }: { device: MobileAppDevice; className?: string }) {
    const t = useTranslations('layout.mobileApp')
    const stores: MobileOs[] = device === 'desktop' ? ['ios', 'android'] : [device]
    return (
        <div className={cn('flex flex-wrap gap-2', className)}>
            {stores.map(os => (
                <Button key={os} asChild variant={device === 'desktop' ? 'outline' : 'default'} className="min-w-0 flex-1 basis-36">
                    <a href={MOBILE_STORE_URLS[os]} target="_blank" rel="noopener noreferrer" onClick={() => track('app_download_clicked', { platform: os, placement: 'web_app' })}>
                        <ProviderIcon provider={STORE_MARK[os]} className="size-4" />
                        {t(STORE_LABEL[os])}
                    </a>
                </Button>
            ))}
        </div>
    )
}
