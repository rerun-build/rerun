'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { estimateRunAlertAction, loadRunAlertsAction, saveRunAlertsAction } from '@/app/api/_actions/run-alerts.actions'
import { useErrorText } from '@/hooks/useErrorText'
import type { RunAlert } from '@/lib/notifications/run-alerts'
import { useSession } from '@/supabase/session/SessionProvider'

type Loaded = { workspaceId: number; alerts: RunAlert[]; fired: Record<string, number> }

// The alerts of the person signed in, in the tab's workspace. Saved as they change, one write after
// the other so the last list wins; a write refused puts back what is stored.
export function useRunAlerts() {
    const workspaceId = useSession().user?.workspace_id ?? null
    const t = useTranslations('notifications.settings')
    const errorText = useErrorText()
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [failedFor, setFailedFor] = useState<number | null>(null)
    const [reloads, setReloads] = useState(0)
    const saving = useRef<Promise<void>>(Promise.resolve())

    useEffect(() => {
        if (workspaceId === null) return
        loadRunAlertsAction()
            .catch(() => null)
            .then(result => {
                if (result?.ok) setLoaded({ workspaceId, alerts: result.alerts, fired: result.fired })
                else setFailedFor(workspaceId)
            })
    }, [workspaceId, reloads])

    const update = useCallback(
        (alerts: RunAlert[]) => {
            if (workspaceId === null) return
            setLoaded(current => (current?.workspaceId === workspaceId ? { ...current, alerts } : current))
            saving.current = saving.current.then(async () => {
                const result = await saveRunAlertsAction(alerts).catch(() => ({ ok: false as const, error: t('networkError') }))
                if (result.ok) return
                toast.error(t('saveFailed'), { description: errorText(result) })
                setReloads(count => count + 1)
            })
        },
        [workspaceId, t, errorText]
    )

    const retry = useCallback(() => {
        setFailedFor(null)
        setReloads(count => count + 1)
    }, [])

    const current = loaded?.workspaceId === workspaceId ? loaded : null
    return { alerts: current?.alerts ?? null, fired: current?.fired, loadFailed: !current && failedFor === workspaceId, update, retry }
}

// How many times the rule would have gone off over the last 7 days, counted by the hub a moment after
// the last change. The previous count stays on screen while the next one is counted.
export function useAlertEstimate(alert: RunAlert | undefined): number | null {
    const [counted, setCounted] = useState<{ alertId: string; count: number | null } | null>(null)
    // Neither the switch nor the channel changes the count: only what decides when it goes off.
    const key = alert ? JSON.stringify({ ...alert, enabled: true, email: false }) : null

    useEffect(() => {
        if (!key) return
        const rule = JSON.parse(key) as RunAlert
        let cancelled = false
        const timer = setTimeout(async () => {
            const result = await estimateRunAlertAction(rule).catch(() => null)
            if (!cancelled) setCounted({ alertId: rule.id, count: result?.count ?? null })
        }, 300)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [key])

    return alert && counted?.alertId === alert.id ? counted.count : null
}
