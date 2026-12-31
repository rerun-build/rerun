'use client'

import { useTranslations } from 'next-intl'

import { BrokeredConnect, type BrokeredConnectProps } from '@/components/services/BrokeredConnect'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Icon } from '@/components/ui/icon'
import { ShieldCheck } from '@/lib/icons'

// Connect a Composio service: Composio hosts the sign-in, and the callback verifies the connected account.
export function ComposioConnect(props: BrokeredConnectProps) {
    const t = useTranslations('services.connect')
    return (
        <BrokeredConnect
            {...props}
            channel="composio-oauth"
            startPath="/api/oauth/composio/start"
            startFailed={t('startFailed')}
            notice={
                <Alert variant="warning" stripes className="grid-cols-[auto_1fr] gap-x-3 gap-y-0">
                    <Icon icon={ShieldCheck} size="sm" className="row-span-2 self-center" />
                    <AlertTitle className="col-start-2 leading-tight">{t('secureTitle')}</AlertTitle>
                    <AlertDescription className="col-start-2 leading-snug">{t('secureBody')}</AlertDescription>
                </Alert>
            }
        />
    )
}
