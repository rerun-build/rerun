'use client'

import type { AiDataSettings, CoworkersOffRegion } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { loadAiDataAction, loadOffRegionAction, saveAiDataAction, type WorkspaceAiDataView } from '@/app/api/_actions/ai-data.actions'
import { loadWorkspaceInboundMailAction, saveWorkspaceInboundMailAction } from '@/app/api/_actions/coworker-email.actions'
import { loadSessionReplaysLockAction, saveSessionReplaysAction } from '@/app/api/_actions/workspace.actions'
import { AiDataPage, type ScreenRecordingProps } from '@/components/settings/ai-data/AiDataPanel'
import { WorkspaceInboundMail } from '@/components/settings/WorkspaceInboundMail'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useErrorText } from '@/hooks/useErrorText'
import { useCan } from '@/hooks/useCan'
import { ANALYTICS_CONFIGURED } from '@/lib/analytics'
import { useSession } from '@/supabase/session/SessionProvider'

// The Privacy page of Settings. Each choice is saved as it is made, and put back if the hub refuses it.
export function WorkspacePrivacyPage() {
    const t = useTranslations('workspace.settings')
    const errorText = useErrorText()
    const isAdmin = useCan('workspace.settings')
    const [view, setView] = useState<WorkspaceAiDataView | null>(null)
    const [offRegion, setOffRegion] = useState<CoworkersOffRegion>({})
    const [savedAt, setSavedAt] = useState<number>()
    const saving = useRef(0)
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const inboundMail = useInboundMail()
    const screenRecording = useScreenRecording(isAdmin ? undefined : t('adminOnly'))

    useEffect(() => {
        let live = true
        void loadAiDataAction().then(result => {
            if (!live) return
            if (result.ok) setView(result.view)
            setFailed(!result.ok)
        })
        return () => {
            live = false
        }
    }, [attempt])

    useEffect(() => {
        let live = true
        void loadOffRegionAction().then(found => {
            if (live) setOffRegion(found)
        })
        return () => {
            live = false
        }
    }, [])

    if (failed && !view)
        return (
            <ReadError
                error={null}
                onRetry={() => {
                    setFailed(false)
                    setAttempt(count => count + 1)
                }}
                className="mx-4 mt-2"
            />
        )
    if (!view) return <PrivacySkeleton />

    const change = async (next: AiDataSettings) => {
        const previous = view.settings
        const attempt = ++saving.current
        setView({ ...view, settings: next })
        const result = await saveAiDataAction(next)
        if (attempt !== saving.current) return
        if (result.ok) return setSavedAt(Date.now())
        setView(current => (current ? { ...current, settings: previous } : current))
        toast.error(errorText(result))
    }

    const disabledReason = isAdmin ? undefined : t('adminOnly')
    return (
        <AiDataPage value={view.settings} onChange={change} disabledReason={disabledReason} managedBy={view.lockedBy ?? undefined} offRegion={offRegion} machine={view.machine} savedAt={savedAt} screenRecording={screenRecording}>
            {inboundMail.receives !== null && <WorkspaceInboundMail receives={inboundMail.receives} onChange={inboundMail.change} disabledReason={disabledReason} />}
        </AiDataPage>
    )
}

// Whether the workspace's coworkers receive mail: null while it is read, and on an install that sends none.
function useInboundMail() {
    const errorText = useErrorText()
    const [receives, setReceives] = useState<boolean | null>(null)
    const saving = useRef(0)

    useEffect(() => {
        let live = true
        void loadWorkspaceInboundMailAction().then(result => {
            if (live && result.ok) setReceives(result.receives)
        })
        return () => {
            live = false
        }
    }, [])

    const change = async (next: boolean) => {
        const attempt = ++saving.current
        setReceives(next)
        const result = await saveWorkspaceInboundMailAction(next)
        if (attempt !== saving.current || result.ok) return
        setReceives(!next)
        toast.error(errorText(result))
    }

    return { receives, change }
}

// The workspace's own switch, read from the session: once saved, the session reads it again and the tab's
// recorder follows. An organization that turned the recording off keeps it off and locked.
function useScreenRecording(memberReason: string | undefined): ScreenRecordingProps | undefined {
    const t = useTranslations('workspace.aiData.replays')
    const errorText = useErrorText()
    const { workspace, refreshWorkspace } = useSession()
    const [lock, setLock] = useState<{ organizationId: string; offBy: string | null }>()
    const [chosen, setChosen] = useState<boolean>()
    const [savedAt, setSavedAt] = useState<number>()
    const saving = useRef(0)
    const organizationId = workspace?.organization_id ?? null

    const offBy = organizationId && lock?.organizationId === organizationId ? lock.offBy : null

    useEffect(() => {
        if (!organizationId) return
        let live = true
        void loadSessionReplaysLockAction().then(result => {
            if (live) setLock({ organizationId, offBy: result.ok ? result.offBy : null })
        })
        return () => {
            live = false
        }
    }, [organizationId])

    if (!ANALYTICS_CONFIGURED || !workspace) return undefined

    const change = async (on: boolean) => {
        const attempt = ++saving.current
        setChosen(on)
        const result = await saveSessionReplaysAction(on)
        if (attempt !== saving.current) return
        if (result.ok) {
            await refreshWorkspace()
            if (attempt !== saving.current) return
            setChosen(undefined)
            return setSavedAt(Date.now())
        }
        setChosen(undefined)
        toast.error(errorText(result))
    }

    const lockedBy = offBy ? t('setBy', { organization: offBy }) : undefined
    return { on: !offBy && (chosen ?? workspace.session_replays), onChange: change, disabledReason: memberReason ?? lockedBy, lockedBy, savedAt }
}

// Laid out like the page: the machine, the three routes, the five features, then the screen recording.
function PrivacySkeleton() {
    return (
        <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
            {[1, 3, 5, ...(ANALYTICS_CONFIGURED ? [1] : [])].map((rows, group) => (
                <div key={group} className="flex flex-col gap-2.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-64 max-w-full" />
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
