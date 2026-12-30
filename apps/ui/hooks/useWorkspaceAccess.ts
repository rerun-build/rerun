'use client'

import { ARCHIVE_RETENTION_DAYS } from '@/lib/archive/retention'
import { useWorkspaceManager, type WorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { useNow } from '@/hooks/useNow'
import { isMachineEntitled, isPausedAt } from '@rerun/cloud/billing'
import { formatDate } from '@rerun/i18n/format'
import { useSession } from '@/supabase/session/SessionProvider'
import { useLocale, useTranslations } from 'next-intl'
import { DAY_MS } from '@rerun/contracts'

// `paused`: the plan ended, or its owner paused it from the cancel flow, and the machine was archived
// away; the board still draws every agent, locked. `restoring`: the workspace pays again and its
// archive is on its way back to a machine.
export type WorkspaceAccess = 'live' | 'paused' | 'restoring'

type WorkspaceAccessState = {
    access: WorkspaceAccess
    // Nobody used the workspace for a while and its machine was given back: it wakes behind a welcome of
    // its own (WelcomeBack), which says nothing of an archive nor of a payment.
    asleep: boolean
    keptUntil: Date | null
    needsMachineReason: string | null
    paymentFailed: boolean
    // The pause its owner chose instead of leaving: the day it comes back and billing resumes.
    pausedUntil: Date | null
    // Run by an organization, which is the one to bring it back.
    manager: WorkspaceManager | null
}

const LIVE: WorkspaceAccessState = { access: 'live', asleep: false, keptUntil: null, needsMachineReason: null, paymentFailed: false, pausedUntil: null, manager: null }

// A pause ends on a date, not on an event the session hears about: read the clock now and then.
const PAUSE_CLOCK_MS = 60_000

// `needsMachineReason` is what a control that needs the machine says while it is disabled.
// `paymentFailed`: paused over a declined charge, with the subscription still there to be paid.
export function useWorkspaceAccess(): WorkspaceAccessState {
    const { workspace } = useSession()
    const archivedAt = workspace?.boxes_archived_at ?? null
    const t = useTranslations('workspace.access')
    const tManaged = useTranslations('managed.paused')
    const manager = useWorkspaceManager()
    // Only a workspace with a pause set has a date to cross while the board is open.
    const now = useNow(workspace?.pause_starts_at && workspace.pause_ends_at ? PAUSE_CLOCK_MS : null)
    const locale = useLocale()
    if (!workspace) return LIVE

    // Put away by its organization, whatever its machine has come to: nothing expires, nothing is owed.
    if (manager) {
        if (!isMachineEntitled(workspace.subscription_status)) return { ...LIVE, access: 'paused', needsMachineReason: tManaged('reason', { manager: manager.name }), manager }
        return archivedAt ? { ...LIVE, access: 'restoring', needsMachineReason: t('restoring'), manager } : { ...LIVE, manager }
    }

    // Paused from the cancel flow: the status stays `active` the whole time, so the pause is read
    // first, and it reads as paused rather than restoring even before the teardown archives it.
    if (isPausedAt(workspace, new Date(now)) && workspace.pause_ends_at) {
        const pausedUntil = new Date(workspace.pause_ends_at)
        const keptUntil = archivedAt ? new Date(new Date(archivedAt).getTime() + ARCHIVE_RETENTION_DAYS * DAY_MS) : null
        return { ...LIVE, access: 'paused', keptUntil, pausedUntil, needsMachineReason: t('pausedUntil', { date: formatDate(pausedUntil, locale, { month: 'short', day: 'numeric' }) }) }
    }

    const entitled = isMachineEntitled(workspace.subscription_status)
    if (workspace.asleep_at && entitled) return { ...LIVE, access: 'restoring', asleep: true, needsMachineReason: t('restoring') }

    if (!archivedAt) return LIVE

    const access = entitled ? 'restoring' : 'paused'
    const paymentFailed = workspace.subscription_status === 'past_due'
    // A plan that ends during a sleep starts its days of keeping then, not when it fell asleep.
    const keptUntil = workspace.asleep_at ? null : new Date(new Date(archivedAt).getTime() + ARCHIVE_RETENTION_DAYS * DAY_MS)
    return { ...LIVE, access, keptUntil, needsMachineReason: paymentFailed ? t('paymentFailed') : t(access), paymentFailed }
}
