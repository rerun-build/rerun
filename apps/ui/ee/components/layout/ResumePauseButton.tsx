'use client'

import { useCan } from '@/hooks/useBoxAccess'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { resumePausedSubscriptionAction } from '@/ee/actions/billing.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { useSession } from '@/supabase/session/SessionProvider'

/**
 * Ends the pause a paying customer chose in the cancel flow before its date: once the pause has
 * started, a new month starts and is billed that day, and the machine comes back on its own within
 * minutes. Only a role that pays does.
 */
export function ResumePauseButton({ variant = 'default', size, onResumed }: { variant?: 'default' | 'outline'; size?: 'sm'; onResumed?: () => void | Promise<void> }) {
    const t = useTranslations('billing.pause')
    const tAdmin = useTranslations('layout.workspaceMenu.adminOnly')
    const canPay = useCan('workspace.billing')
    const { refreshWorkspace } = useSession()
    const errorText = useErrorText()
    const [busy, setBusy] = useState(false)

    const resume = async () => {
        setBusy(true)
        const result = await resumePausedSubscriptionAction()
        setBusy(false)
        if (!result.ok) {
            toast.error(t('resumeFailed'), { description: errorText(result) })
            return
        }
        toast.success(t('resumed'))
        await refreshWorkspace()
        await onResumed?.()
    }

    return (
        <TooltipDisabledReason reason={canPay ? undefined : tAdmin('billing')}>
            <Button variant={variant} size={size} highlight={variant === 'outline' && !size} disabled={!canPay || busy} onClick={() => void resume()}>
                {t('resumeNow')}
            </Button>
        </TooltipDisabledReason>
    )
}
