'use client'

import { useTranslations } from 'next-intl'

import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { isRefusal } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { AlertCircleIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// What a screen shows when its read failed, in place of an empty list that would read as "nothing
// here". Pairs with useActionRead: `error` is what the read threw, `onRetry` its retry. A refusal says
// why, without the button: trying again would only be refused again.
export function ReadError({ error, onRetry, title, description, className }: { error: unknown; onRetry: () => void; title?: string; description?: string; className?: string }) {
    const t = useTranslations('common.readFailed')
    const errorText = useErrorText()
    const unexplained = description ?? t('description')
    const reason = error instanceof RefusalError ? errorText(error.refusal, unexplained) : unexplained

    return (
        <Alert variant="danger" className={cn('min-h-fit', className)}>
            <AlertCircleIcon />
            <AlertTitle>{title ?? t('title')}</AlertTitle>
            <AlertDescription>{reason}</AlertDescription>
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

// The same where one line is missing rather than a panel.
export function ReadErrorLine({ onRetry, className }: { onRetry: () => void; className?: string }) {
    const t = useTranslations('common.readFailed')
    return (
        <p className={cn('flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground', className)}>
            {t('title')}
            <button type="button" onClick={onRetry} className="font-medium text-foreground underline-offset-2 hover:underline">
                {t('retry')}
            </button>
        </p>
    )
}
