'use client'

import { useTranslations } from 'next-intl'

import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { isRefusal } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { AlertCircleIcon } from '@/lib/icons'

// What a screen shows when its read failed, in place of an empty list that would read as "nothing
// here". Pairs with useActionRead: `error` is what the read threw, `onRetry` its retry. A refusal says
// why, without the button: trying again would only be refused again.
export function ReadError({ error, onRetry, className }: { error: unknown; onRetry: () => void; className?: string }) {
    const t = useTranslations('common.readFailed')
    const errorText = useErrorText()
    const description = error instanceof RefusalError ? errorText(error.refusal, t('description')) : t('description')

    return (
        <Alert variant="danger" className={className}>
            <AlertCircleIcon />
            <AlertTitle>{t('title')}</AlertTitle>
            <AlertDescription>{description}</AlertDescription>
            {!isRefusal(error) && (
                <AlertAction>
                    <Button size="xs" variant="outline" onClick={onRetry}>
                        {t('retry')}
                    </Button>
                </AlertAction>
            )}
        </Alert>
    )
}
