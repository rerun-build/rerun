'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { newCoworkerAddressAction, updateCoworkerEmailAction } from '@/app/api/_actions/coworker-email.actions'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useErrorText } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { CoworkerEmailSettings, CoworkerEmailState } from '@/lib/email/coworker-senders'
import type { SuccessResult } from '@/lib/i18n/action-error'

import { CoworkerEmailLine } from './CoworkerEmailLine'
import { CoworkerEmailPanel } from './CoworkerEmailPanel'

// Read once a page: a card reopened shows its address at once, and once one address came back the
// next card waits on a skeleton of the line rather than growing under it. An install that sends no
// mail never shows one.
const known = new Map<string, CoworkerEmailState>()
let addressesShown = false

function useCoworkerEmail(agentId: string) {
    const [email, setEmail] = useState<CoworkerEmailState | null>(() => known.get(agentId) ?? null)
    const [loading, setLoading] = useState(!known.has(agentId))
    const latest = useRef(0)
    const errorText = useErrorText()

    useEffect(() => {
        let live = true
        void readBootPartFor('agentEmail', agentId).then(read => {
            if (!live) return
            if (read) {
                known.set(agentId, read)
                addressesShown = true
            }
            setEmail(read)
            setLoading(false)
        })
        return () => {
            live = false
        }
    }, [agentId])

    // Shown at once, then replaced by what the hub kept, or put back when it refused.
    const save = useCallback(
        (shown: CoworkerEmailState | null, request: () => Promise<SuccessResult & { email?: CoworkerEmailSettings }>) => {
            const previous = known.get(agentId) ?? null
            const attempt = ++latest.current
            if (shown) {
                known.set(agentId, shown)
                setEmail(shown)
            }
            void request().then(result => {
                if (attempt !== latest.current) return
                if (result.success && result.email && previous) {
                    const kept = { ...result.email, workspaceReceives: previous.workspaceReceives }
                    known.set(agentId, kept)
                    setEmail(kept)
                    return
                }
                if (previous) known.set(agentId, previous)
                setEmail(previous)
                toast.error(errorText(result))
            })
        },
        [agentId, errorText],
    )

    const change = useCallback(
        (next: CoworkerEmailSettings) => {
            const previous = known.get(agentId)
            save(previous ? { ...next, workspaceReceives: previous.workspaceReceives } : null, () => updateCoworkerEmailAction(agentId, { senderName: next.senderName, allowedSenders: next.allowedSenders, unknownSenders: next.unknownSenders, level: next.level }))
        },
        [agentId, save],
    )

    const renew = useCallback(() => save(null, () => newCoworkerAddressAction(agentId)), [agentId, save])

    return { email, loading, change, renew }
}

/** The coworker's own address under its name, with who may write to it. Nothing when mail is off. */
export function CoworkerEmail({ agentId, name }: { agentId: string; name: string }) {
    const { email, loading, change, renew } = useCoworkerEmail(agentId)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = useAgentPermissionReason('coworkers.edit', agentId)

    if (loading && addressesShown) return <Skeleton className="my-1 h-4 w-44 rounded-md" />
    if (!email) return null
    return <CoworkerEmailLine name={name} email={email} onChange={change} onNewAddress={renew} workspaceReceives={email.workspaceReceives} manageReason={canManage ? undefined : manageReason} />
}

/** The same settings on a screen of their own, opened from the Email add-on. */
export function CoworkerEmailScreen({ agentId, name }: { agentId: string; name: string }) {
    const { email, loading, change, renew } = useCoworkerEmail(agentId)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = useAgentPermissionReason('coworkers.edit', agentId)

    if (loading) return <Skeleton className="mx-4 mt-2 h-64 rounded-xl" />
    if (!email) return null
    return <CoworkerEmailPanel name={name} email={email} onChange={change} onNewAddress={renew} workspaceReceives={email.workspaceReceives} manageReason={canManage ? undefined : manageReason} />
}
