'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { getCoworkerEmailAction, updateCoworkerEmailAction } from '@/app/api/_actions/coworker-email.actions'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useErrorText } from '@/hooks/useErrorText'
import type { CoworkerEmailSettings } from '@/lib/email/coworker-senders'

import { CoworkerEmailLine } from './CoworkerEmailLine'

// Read once a page: a card reopened shows its address at once, and once one address came back the
// next card waits on a skeleton of the line rather than growing under it. An install that sends no
// mail never shows one.
const known = new Map<string, CoworkerEmailSettings>()
let addressesShown = false

function useCoworkerEmail(agentId: string) {
    const [email, setEmail] = useState<CoworkerEmailSettings | null>(() => known.get(agentId) ?? null)
    const [loading, setLoading] = useState(!known.has(agentId))
    const latest = useRef(0)
    const errorText = useErrorText()

    useEffect(() => {
        let live = true
        void getCoworkerEmailAction(agentId).then(read => {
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

    const change = useCallback(
        (next: CoworkerEmailSettings) => {
            const previous = known.get(agentId) ?? null
            const request = ++latest.current
            known.set(agentId, next)
            setEmail(next)
            void updateCoworkerEmailAction(agentId, { senderName: next.senderName, allowedSenders: next.allowedSenders, unknownSenders: next.unknownSenders }).then(result => {
                if (request !== latest.current) return
                if (result.success && result.email) {
                    known.set(agentId, result.email)
                    setEmail(result.email)
                    return
                }
                if (previous) known.set(agentId, previous)
                setEmail(previous)
                toast.error(errorText(result))
            })
        },
        [agentId, errorText],
    )

    return { email, loading, change }
}

/** The coworker's own address under its name, with who may write to it. Nothing when mail is off. */
export function CoworkerEmail({ agentId, name }: { agentId: string; name: string }) {
    const { email, loading, change } = useCoworkerEmail(agentId)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = useAgentPermissionReason('coworkers.edit', agentId)

    if (loading && addressesShown) return <Skeleton className="my-1 h-4 w-44 rounded-md" />
    if (!email) return null
    return <CoworkerEmailLine name={name} email={email} onChange={change} manageReason={canManage ? undefined : manageReason} />
}
