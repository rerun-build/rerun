'use client'

import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { toast as notify } from 'sonner'

import { generalMessageCountAction, resetGeneralAction } from '@/app/api/_actions/session.actions'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useErrorText } from '@/hooks/useErrorText'
import { BrainIcon, CalendarClock, FolderIcon, MessagesSquare, PuzzleIcon, RefreshCcwIcon } from '@/lib/icons'

type ResetGeneralOptions = {
    // General's row, null before anyone spoke in it: nothing to reset then.
    sessionId: string | null
    // A coworker's General, which every member shares; the Chief of Staff's is the person's own.
    shared: boolean
    onDone: () => void
}

/** What the General tab's menu and the context gauge call; the gauge also says how full the context is. */
export type GeneralReset = { request: () => void; reportContext: (percent: number | null) => void }

/**
 * Starts General over empty: the one it was is archived, never deleted. `request` opens the dialog,
 * `dialog` is mounted beside the chat.
 */
export function useResetGeneral({ sessionId, shared, onDone }: ResetGeneralOptions): GeneralReset & { dialog: ReactNode } {
    const t = useTranslations('agent.resetGeneral')
    const errorText = useErrorText()
    const [open, setOpen] = useState(false)
    const [pending, setPending] = useState(false)
    // Undefined while it is read, null when the machine cannot count.
    const [messageCount, setMessageCount] = useState<number | null | undefined>(undefined)
    const contextRef = useRef<number | null>(null)
    const [contextPercent, setContextPercent] = useState<number | null>(null)

    useEffect(() => {
        if (!open || !sessionId) return
        let alive = true
        generalMessageCountAction(sessionId)
            .catch(() => null)
            .then(count => alive && setMessageCount(count))
        return () => {
            alive = false
        }
    }, [open, sessionId])

    const reset = async () => {
        if (!sessionId) return
        setPending(true)
        try {
            const result = await resetGeneralAction(sessionId).catch(() => ({ ok: false as const, error: '' }))
            if (!result.ok) return void notify.error(errorText(result))
            notify(t('done'))
            onDone()
        } finally {
            setPending(false)
            setOpen(false)
        }
    }

    const close = (next: boolean) => !next && !pending && setOpen(false)

    const request = useCallback(() => {
        setContextPercent(contextRef.current)
        setMessageCount(undefined)
        setOpen(true)
    }, [])
    const reportContext = useCallback((percent: number | null) => {
        contextRef.current = percent
    }, [])

    const dialog = (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="flex max-h-[min(36rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
                <DialogHeaderBar icon={RefreshCcwIcon} title={t('title')} description={t(shared ? 'description' : 'descriptionOwn')} />
                <ScrollFade className="min-h-0 flex-1 p-4">
                    <GoesAndStays messageCount={messageCount} contextPercent={contextPercent} />
                </ScrollFade>
                <DialogFooter className="m-0">
                    <Button type="button" variant="outline" onClick={() => close(false)} disabled={pending}>
                        {t('cancel')}
                    </Button>
                    <Button type="button" onClick={() => void reset()} loading={pending}>
                        {t('confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )

    return { request, reportContext, dialog }
}

/** The way in from the context gauge, once General's context is getting full. */
export function ResetGeneralAction({ onReset }: { onReset: () => void }) {
    const t = useTranslations('agent.resetGeneral')
    return (
        <Button type="button" variant="ghost" size="xs" className="w-full justify-start text-muted-foreground" onClick={onReset}>
            <RefreshCcwIcon />
            {t('menu')}
        </Button>
    )
}

type Line = { icon: ComponentType<{ className?: string }>; label: ReactNode; key: string }

function GoesAndStays({ messageCount, contextPercent }: { messageCount: number | null | undefined; contextPercent: number | null }) {
    const t = useTranslations('agent.resetGeneral')
    const messages = messageCount === undefined ? <Skeleton className="h-4 w-24" /> : messageCount === null ? t('goes.messagesUnknown') : t('goes.messages', { count: messageCount })
    const goes: Line[] = [
        { key: 'messages', icon: MessagesSquare, label: messages },
        { key: 'context', icon: RefreshCcwIcon, label: contextPercent === null ? t('goes.contextUnknown') : t('goes.context', { percent: contextPercent }) },
    ]
    const stays: Line[] = [
        { key: 'memory', icon: BrainIcon, label: t('stays.memory') },
        { key: 'skills', icon: PuzzleIcon, label: t('stays.skills') },
        { key: 'files', icon: FolderIcon, label: t('stays.files') },
        { key: 'routines', icon: CalendarClock, label: t('stays.routines') },
        { key: 'threads', icon: MessagesSquare, label: t('stays.threads') },
    ]

    return (
        <div className="grid gap-3 sm:grid-cols-2">
            <LineList title={t('goes.title')} lines={goes} />
            <LineList title={t('stays.title')} lines={stays} />
        </div>
    )
}

function LineList({ title, lines }: { title: string; lines: Line[] }) {
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{title}</span>
            <ul className="flex flex-col gap-1">
                {lines.map(({ key, icon: Glyph, label }) => (
                    <li key={key} className="flex items-center gap-2 text-sm">
                        <Glyph className="size-3.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 truncate">{label}</div>
                    </li>
                ))}
            </ul>
        </div>
    )
}
