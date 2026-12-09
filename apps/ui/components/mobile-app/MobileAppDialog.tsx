'use client'

import { detectMobileOs } from '@rerun/contracts'
import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Smartphone } from '@/lib/icons'
import { MOBILE_APP_QR_URL, type MobileAppDevice } from '@/lib/mobile-app'
import { useMobileAppStore } from '@/stores/mobile-app.store'

import { MobileAppQr } from './MobileAppQr'
import { MobileStoreButtons } from './MobileStoreButtons'

export function MobileAppDialog() {
    const t = useTranslations('layout.mobileApp')
    const open = useMobileAppStore(s => s.open)
    const setOpen = useMobileAppStore(s => s.setOpen)
    const device = useClientValue<MobileAppDevice>(() => detectMobileOs(navigator.userAgent) ?? 'desktop', 'desktop')

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeaderBar icon={Smartphone} title={t('title')} description={t('description')} />
                {device === 'desktop' ? (
                    <div className="flex flex-col items-center gap-4">
                        <MobileAppQr url={MOBILE_APP_QR_URL} label={t('qrLabel')} className="w-full max-w-52" />
                        <p className="text-center text-sm text-muted-foreground">{t('scan')}</p>
                        <MobileStoreButtons device={device} className="w-full" />
                    </div>
                ) : (
                    <MobileStoreButtons device={device} />
                )}
            </DialogContent>
        </Dialog>
    )
}
