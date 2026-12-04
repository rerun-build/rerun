'use client'

import { stopAlertEmailsByTokenAction } from '@/app/api/_actions/run-alerts.actions'
import { Button } from '@/components/ui/button'
import { useErrorText } from '@/hooks/useErrorText'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

// The page an alert's email links to: one button, since the alerts themselves are set in the app.
export function StopAlertEmails({ token }: { token: string }) {
    const t = useTranslations('publicPages.unsubscribe')
    const errorText = useErrorText()
    const [state, setState] = useState<'idle' | 'stopping' | 'stopped'>('idle')

    const stop = async () => {
        setState('stopping')
        const result = await stopAlertEmailsByTokenAction(token).catch(() => null)
        if (result?.ok) return setState('stopped')
        setState('idle')
        toast.error(errorText(result ?? {}))
    }

    if (state === 'stopped') return <p className="px-3 text-sm text-foreground">{t('alertsStopped')}</p>
    return (
        <div className="px-3">
            <Button type="button" onClick={stop} disabled={state === 'stopping'}>
                {t('stopAlerts')}
            </Button>
        </div>
    )
}
