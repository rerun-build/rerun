'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { invalidateConnectorServices } from '@/hooks/useConnectorServices'
import { useErrorText } from '@/hooks/useErrorText'
import { refreshMcpServerStatuses } from '@/hooks/useMcpServerStatuses'
import { signInThroughLink, type DesktopServiceSignIn, type DesktopServiceTarget, type DesktopSignInWait } from '@/lib/desktop-shell/service-sign-in'
import { usePaidAppsStore } from '@/stores/paid-apps.store'

import type { PendingLink } from './connect-link'

type LinkSignIn = {
    // `preparing`: the link is not in the clipboard yet. Null when no link is out.
    phase: 'preparing' | 'waiting' | null
    start: (link: PendingLink) => Promise<void>
    copyAgain: (link: PendingLink) => Promise<void>
    cancel: () => void
}

type LinkSignInOptions = {
    target: DesktopServiceTarget
    fallbackError: string
    // The link the caller's own click is already copying: its wait shows from the first render.
    pendingLink?: PendingLink
    onEnd: (result: DesktopServiceSignIn) => void
}

// A sign-in finished from another browser: fills the link being copied, then waits for it to come back.
export function useLinkSignIn({ target, fallbackError, pendingLink, onEnd }: LinkSignInOptions): LinkSignIn {
    const errorText = useErrorText()
    const [phase, setPhase] = useState<LinkSignIn['phase']>(pendingLink ? 'preparing' : null)
    // Dropped before its sign-in even started: the server it signs in to did not answer.
    useEffect(() => {
        const giveUp = () => setPhase(null)
        pendingLink?.dropped.addEventListener('abort', giveUp)
        return () => pendingLink?.dropped.removeEventListener('abort', giveUp)
    }, [pendingLink])
    const waiting = useRef<{ link: PendingLink; wait: DesktopSignInWait } | null>(null)
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    // A link pasted once its screen was left still connects the account: the screens that show its
    // status are refreshed, the one that is gone hears nothing.
    const end = (result: DesktopServiceSignIn) => {
        if (mounted.current) return onEnd(result)
        if (!result.ok) return
        if ('vaultItemId' in target) return usePaidAppsStore.getState().bumpRevision()
        invalidateConnectorServices(target.agentId)
        if ('server' in target) refreshMcpServerStatuses(target.agentId)
    }

    const start = async (link: PendingLink) => {
        const wait = signInThroughLink(target, fallbackError)
        if (!wait || link.dropped.aborted) {
            wait?.cancel()
            link.drop()
            setPhase(null)
            return
        }
        waiting.current = { link, wait }
        setPhase('preparing')
        link.dropped.addEventListener('abort', () => {
            wait.cancel()
            setPhase(null)
        })
        const made = await wait.link()
        if (link.dropped.aborted) return
        if (!made.ok) {
            link.drop()
            end(made)
            return
        }
        link.fill(made.url)
        setPhase('waiting')
        const result = await wait.finished
        if (!result) return
        setPhase(null)
        end(result)
    }

    const copyAgain = async (link: PendingLink) => {
        const made = await waiting.current?.wait.link()
        if (made?.ok) return link.fill(made.url)
        link.drop()
        if (made) toast.error(errorText(made))
    }

    return { phase, start, copyAgain, cancel: () => (waiting.current?.link ?? pendingLink)?.drop() }
}
