'use client'

import { Skeleton } from '@rerun/ui/primitives'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { remoteComputerShell, useLinkThisComputer, useThisComputer } from '@/components/computers/link-this-computer'
import { HITL_CANCELLED, pendingComputerLink, serializeComputerLinked } from '@/lib/chat-hitl'
import { landingUrl } from '@/lib/site'
import { useSession } from '@/supabase/session/SessionProvider'

import { ComputerLinkCard, type ComputerLinkPlace, type ComputerLinkStep } from './ComputerLinkCard'

// How long the card waits for the new link to reach the engine before it resumes the coworker anyway.
export const LINK_ONLINE_WAIT_MS = 15_000

type ComputerLinkBlockProps = { input: Record<string, unknown>; coworkerName?: string; onReply: (text: string) => void }

// The card of `request_computer_link` where it waits in the chat. In the desktop app it links the
// computer the app runs on, then the reply resumes the coworker, which finds the computer among its
// tools. On the web it can only send the person to the desktop app: the card waits there too.
export function ComputerLinkBlock({ input, coworkerName, onReply }: ComputerLinkBlockProps) {
    const { reason } = pendingComputerLink(input)
    const machine = useThisComputer()
    const linkThisComputer = useLinkThisComputer(machine)
    const { workspace } = useSession()
    const [state, setState] = useState<ComputerLinkStep>({ step: 'offer' })
    // The handle just linked, while the app connects it to the engine.
    const [connecting, setConnecting] = useState<string | null>(null)
    // Answering twice starts two runs on the same conversation: the latch has to be a ref.
    const answered = useRef(false)

    const reply = (text: string) => {
        if (answered.current) return
        answered.current = true
        onReply(text)
    }

    // The app already holds a link of this computer to this workspace: the coworker only has to hear it.
    const linkHere = machine && workspace ? machine.links.find(link => link.workspaceId === workspace.id && link.status !== 'revoked') : undefined

    // A coworker resumed before the app is connected finds the computer offline and says so: the
    // reply waits for the link to be online, or gives up waiting after a while. The card stays on
    // "Linking…" until the receipt takes its place.
    const resume = useEffectEvent((handle: string) => reply(serializeComputerLinked({ handle })))
    const online = linkHere?.status === 'online'
    useEffect(() => {
        if (!connecting) return
        if (online) return resume(connecting)
        const timer = setTimeout(() => resume(connecting), LINK_ONLINE_WAIT_MS)
        return () => clearTimeout(timer)
    }, [connecting, online])

    const link = async (name: string) => {
        if (answered.current || state.step === 'linking') return
        if (linkHere) return reply(serializeComputerLinked({ handle: linkHere.handle }))
        setState({ step: 'linking' })
        const linked = await linkThisComputer(name)
        if (!linked) return setState({ step: 'offer' })
        setConnecting(linked.handle)
    }

    if (remoteComputerShell() && !machine) return <Skeleton className="h-44 w-full rounded-lg" />
    const place: ComputerLinkPlace = machine ? { kind: 'desktop', os: machine.machine.os, suggestedName: machine.machine.suggestedName } : { kind: 'web' }

    return (
        <ComputerLinkCard
            place={place}
            state={state}
            reason={reason || undefined}
            coworkerName={coworkerName}
            downloadUrl={landingUrl('/download')}
            onLink={name => void link(name)}
            onSkip={() => {
                if (state.step === 'linking') return
                setState({ step: 'skipped' })
                reply(HITL_CANCELLED.computerLink)
            }}
        />
    )
}
