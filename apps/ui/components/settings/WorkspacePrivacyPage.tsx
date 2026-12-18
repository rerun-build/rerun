'use client'

import type { AiDataSettings } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { loadAiDataAction, loadOffRegionAction, saveAiDataAction, type WorkspaceAiDataView } from '@/app/api/_actions/ai-data.actions'
import type { CoworkersOffRegion } from '@/app/api/_services/ai-data.service'
import { AiDataPage } from '@/components/settings/ai-data/AiDataPanel'
import { Skeleton } from '@/components/ui/skeleton'
import { useErrorText } from '@/hooks/useErrorText'
import { useIsWorkspaceAdmin } from '@/supabase/session/SessionProvider'

// The Privacy page of the Settings dialog. Each choice is saved as it is made, and put back if the
// hub refuses it.
export function WorkspacePrivacyPage() {
    const t = useTranslations('workspace.settings')
    const errorText = useErrorText()
    const isAdmin = useIsWorkspaceAdmin()
    const [view, setView] = useState<WorkspaceAiDataView | null>(null)
    const [offRegion, setOffRegion] = useState<CoworkersOffRegion>({})
    const saving = useRef(0)

    useEffect(() => {
        let live = true
        void loadAiDataAction().then(result => {
            if (!live) return
            if (result.ok) setView(result.view)
            else toast.error(errorText(result))
        })
        return () => {
            live = false
        }
    }, [errorText])

    useEffect(() => {
        let live = true
        void loadOffRegionAction().then(found => {
            if (live) setOffRegion(found)
        })
        return () => {
            live = false
        }
    }, [])

    if (!view) return <PrivacySkeleton />

    const change = async (next: AiDataSettings) => {
        const previous = view.settings
        const attempt = ++saving.current
        setView({ ...view, settings: next })
        const result = await saveAiDataAction(next)
        if (result.ok || attempt !== saving.current) return
        setView(current => (current ? { ...current, settings: previous } : current))
        toast.error(errorText(result))
    }

    return <AiDataPage value={view.settings} onChange={change} disabledReason={isAdmin ? undefined : t('adminOnly')} managedBy={view.lockedBy ?? undefined} offRegion={offRegion} />
}

// Laid out like the page: three region cards, then the five feature rows.
function PrivacySkeleton() {
    return (
        <div className="space-y-8 p-4">
            <div className="space-y-3">
                <Skeleton className="h-4 w-24" />
                <div className="grid gap-2 sm:grid-cols-3">
                    {[0, 1, 2].map(card => (
                        <Skeleton key={card} className="h-32 rounded-lg" />
                    ))}
                </div>
            </div>
            <div className="space-y-3">
                <Skeleton className="h-4 w-24" />
                {[0, 1, 2, 3, 4].map(row => (
                    <Skeleton key={row} className="h-16 rounded-lg" />
                ))}
            </div>
        </div>
    )
}
