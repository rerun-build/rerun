'use client'

import { coworkerDomainOffer } from '@rerun/cloud/billing'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { addCoworkerDomainAction, checkCoworkerDomainAction, loadCoworkerDomainAction, removeCoworkerDomainAction } from '@/app/api/_actions/coworker-domain.actions'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { useBillingStore } from '@/stores/billing.store'
import { useSession } from '@/supabase/session/SessionProvider'

import type { CoworkerDomain } from './coworker-domain'
import { CoworkerDomainPage } from './CoworkerDomainPage'

// While the records are on their way, the page asks Resend again on its own: the wizard moves on once
// Resend verified them. A refresh that fails is left to the next one.
const PENDING_REFRESH_MS = 15_000

// The Email page of Settings, on the hub: what it reads, and the domain added, checked and removed.
export function CoworkerDomainSettings() {
    const tProblems = useTranslations('organization.domains.coworkerEmail.problems')
    const tErrors = useTranslations('errors')
    const errorText = useErrorText()
    const { workspace } = useSession()
    const [checking, setChecking] = useState(false)
    const openBilling = useBillingStore(state => state.openBilling)

    const { data: page, error, retry, update } = useActionRead('coworker-domain', async () => {
        const result = await loadCoworkerDomainAction()
        if (!result.ok) throw new RefusalError(result)
        return result.page
    })

    // Read again after a change, the page swapped once the answer is in.
    const reload = async () => {
        const result = await loadCoworkerDomainAction()
        if (result.ok) update(() => result.page)
    }

    const waiting = page?.domain && page.domain.status !== 'verified'
    useEffect(() => {
        if (!waiting) return
        const timer = setInterval(() => void checkCoworkerDomainAction({ askAgain: false }).then(retry), PENDING_REFRESH_MS)
        return () => clearInterval(timer)
    }, [waiting, retry])

    if (error && !page) return <ReadError error={error} onRetry={retry} className="mx-4 mt-2" />
    if (!page) return <EmailSkeleton />

    const offer = workspace ? coworkerDomainOffer(workspace) : 'none'
    const domain: CoworkerDomain | null = page.domain && { ...page.domain, problem: page.domain.problem && tProblems(page.domain.problem) }

    const change = async (act: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
        const result = await act()
        await reload()
        if (!result.ok) toast.error(errorText(result))
        return result
    }

    return (
        <CoworkerDomainPage
            sharedDomain={page.sharedDomain}
            domain={domain}
            coworkers={page.coworkers}
            checking={checking}
            blockReason={offer === 'open' ? undefined : tErrors('coworkerDomainNeedsPaidPlan')}
            onUpgrade={() => openBilling(undefined, 'coworker_domain')}
            onAdd={async typed => {
                const result = await addCoworkerDomainAction(typed)
                if (!result.ok) return { ok: false, error: errorText(result) }
                await reload()
                return { ok: true }
            }}
            onCheck={async () => {
                setChecking(true)
                await change(checkCoworkerDomainAction)
                setChecking(false)
            }}
            onRemove={() => void change(removeCoworkerDomainAction)}
        />
    )
}

// Laid out like the page: the domain, then a few coworkers.
function EmailSkeleton() {
    return (
        <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
            {[1, 3].map(rows => (
                <div key={rows} className="flex flex-col gap-2.5">
                    <Skeleton className="h-4 w-32" />
                    <div className="flex flex-col gap-px overflow-hidden rounded-xl">
                        {Array.from({ length: rows }, (_, row) => (
                            <Skeleton key={row} className="h-15 rounded-none" />
                        ))}
                    </div>
                </div>
            ))}
        </div>
    )
}
