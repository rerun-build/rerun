'use client'

import { computerHandleOf, settledAdmin, type ComputerAccessRequest, type ComputerAdmin } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { setComputerAdminAction } from '@/app/api/_actions/remote-computers.actions'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'

import { ComputerAdminCard } from './ComputerAdminCard'

const POLL_MS = 10_000

type AdminRead = { computerId: string; admin: ComputerAdmin | null }

async function readAdmin(handle: string): Promise<AdminRead> {
    const read = await readBootPartFor('computerAdmin', handle)
    if (!read.ok) throw new RefusalError(read)
    return read
}

type ComputerAdminBlockProps = {
    request: ComputerAccessRequest
    coworkerName?: string
    onAnswer: (decision: 'approved' | 'declined') => void
    // The card of an ordinary command: sudo is lent already, or the computer cannot be steered from here.
    children: ReactNode
}

// A command stopped on sudo. The yes goes out only once the computer itself said Admin commands are on:
// it starts the run, which would find sudo refused again otherwise.
export function ComputerAdminBlock({ request, coworkerName, onAnswer, children }: ComputerAdminBlockProps) {
    const t = useTranslations('chat.computerAdmin')
    const errorText = useErrorText()
    const handle = computerHandleOf(request.computer)
    const { data, error, loading, retry } = useActionRead(`computer-admin:${handle}`, () => readAdmin(handle))
    const [allowing, setAllowing] = useState(false)
    const [answer, setAnswer] = useState<'allowed' | 'declined' | null>(null)
    // Answering twice starts two runs on the same conversation: the latch has to be a ref.
    const busy = useRef(false)

    // Never over a read still under way: each new one restarts the time limit, and a hub that does not
    // answer would never be said to have failed.
    const settled = !!data && !loading
    useEffect(() => {
        if (answer || !settled) return
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') retry()
        }, POLL_MS)
        return () => clearInterval(timer)
    }, [answer, settled, retry])

    const decline = () => {
        if (busy.current) return
        busy.current = true
        setAnswer('declined')
        onAnswer('declined')
    }

    const asked = { coworkerName, computer: request.computer, reason: request.reason, commands: request.commands, folder: request.cwd, allowing, answer, onDecline: decline }

    if (!data) {
        if (!error && !answer) return <Skeleton className="h-40 w-full rounded-lg" />
        return <ComputerAdminCard {...asked} unread={<ReadError error={error} onRetry={retry} />} />
    }

    const { computerId, admin } = data
    const lent = admin?.on && !admin.pending
    if (!admin || (lent && !allowing && !answer)) return children

    const turnOn = async (until: string | null): Promise<string | null> => {
        const result = await setComputerAdminAction(computerId, { on: true, until }).catch(() => null)
        if (!result?.ok) return errorText(result ?? { code: 'generic' })
        const { on, pending } = await settledAdmin(result.admin, async () => (await readAdmin(handle)).admin)
        if (pending) return t('noAnswer')
        return on ? null : t('refused')
    }

    const allow = async (until: string | null) => {
        if (busy.current) return
        busy.current = true
        setAllowing(true)
        const failure = await turnOn(until)
        setAllowing(false)
        if (failure) {
            busy.current = false
            toast.error(failure)
            retry()
            return
        }
        setAnswer('allowed')
        onAnswer('approved')
    }

    return <ComputerAdminCard {...asked} waitingFor={admin.mine ? undefined : admin.ownerName} needsPassword={!admin.ready} onAllow={until => void allow(until)} />
}
