'use client'

import { useTranslations } from 'next-intl'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { AlertTriangle } from '@/lib/icons'

// Google's terms (antigravity.google/terms, clause 6) allow it to suspend the Antigravity access, not the
// Google account, of someone who uses the plan in another app.
export function AntigravityRiskAlert({ onUseKey }: { onUseKey?: () => void }) {
    const t = useTranslations('connections.antigravity.risk')
    return (
        <Alert variant="warning" stripes className="px-3 py-2.5">
            <AlertTriangle />
            <AlertTitle>{t('title')}</AlertTitle>
            <AlertDescription className="text-xs">{t('description')}</AlertDescription>
            {onUseKey && (
                <Button type="button" size="xs" variant="outline" onClick={onUseKey} className="col-start-2 mt-2 w-fit">
                    {t('useKey')}
                </Button>
            )}
        </Alert>
    )
}
