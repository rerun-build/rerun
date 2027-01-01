'use client'

import type { PageStepsResult } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { TriangleAlertIcon } from '@/lib/icons'

type StoppedTask = Pick<PageStepsResult, 'steps' | 'cause' | 'nothingSent'>

function stopOf({ steps, cause }: StoppedTask) {
    const failed = steps.find(step => step.status === 'failed')
    const problem = failed?.problem === 'signedOut' || failed?.problem === 'missing' ? failed.problem : 'changed'
    return { cause: cause ?? problem, field: failed?.target ?? '' }
}

// Under the steps of a task that stopped: why, whether anything left, and the one thing that gets it going
// again. Someone at the screen, or a site not allowed, is nothing to press about.
export function TaskStopNotice({ result, onSignIn, onAgain }: { result: StoppedTask; onSignIn?: () => void; onAgain?: () => void }) {
    const t = useTranslations('desktop.teach')
    const tSteps = useTranslations('tools.pageSteps')
    const { cause, field } = stopOf(result)
    const next = cause === 'signedOut' ? { label: t('signIn'), run: onSignIn } : cause === 'changed' || cause === 'missing' ? { label: t('again'), run: onAgain } : null
    return (
        <Alert variant="warning" animated={false}>
            <TriangleAlertIcon />
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                    <AlertTitle>{tSteps('stopped', { cause, field })}</AlertTitle>
                    {result.nothingSent && <AlertDescription>{tSteps('nothingSent')}</AlertDescription>}
                </div>
                {next?.run && (
                    <Button size="xs" variant="outline" onClick={next.run}>
                        {next.label}
                    </Button>
                )}
            </div>
        </Alert>
    )
}
