'use client'

import type { TerminalKind } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useErrorText } from '@/hooks/useErrorText'
import { cn } from '@/lib/utils'

import { TerminalKeys } from './TerminalKeys'
import type { TerminalScreenHandle } from './TerminalScreen'
import type { ConnectTerminal, TerminalStatus } from './types'

// xterm needs a browser, and only whoever opens a terminal downloads it.
const TerminalScreen = dynamic(() => import('./TerminalScreen'), { ssr: false })

type TerminalViewProps = {
    kind: TerminalKind
    title: string
    status: TerminalStatus
    connect: ConnectTerminal
    onStatus: (status: TerminalStatus) => void
    // Takes the keyboard each time this changes, while it is set.
    focusKey?: number | string
    className?: string
}

const CONTROL_MASK = 0x1f

// One terminal: what it prints, where the person types, and why it stopped.
export function TerminalView({ kind, title, status, connect, onStatus, focusKey, className }: TerminalViewProps) {
    const screen = useRef<TerminalScreenHandle>(null)
    const [mounted, setMounted] = useState(false)
    const [control, setControl] = useState(false)
    const typing = kind === 'shell' && status.state === 'live'

    useEffect(() => {
        if (mounted && focusKey !== undefined) screen.current?.focus()
    }, [mounted, focusKey])

    const withControl = (data: string) => {
        if (!control) return data
        setControl(false)
        return /^[a-z@[\\\]^_]$/i.test(data) ? String.fromCharCode(data.toUpperCase().charCodeAt(0) & CONTROL_MASK) : data
    }
    const reconnect = () => {
        screen.current?.reconnect()
        // The button goes away with the notice: what is typed next belongs to the new shell.
        if (kind === 'shell') screen.current?.focus()
    }
    const attach = (handle: TerminalScreenHandle | null) => {
        screen.current = handle
        setMounted(handle !== null)
    }

    return (
        // Escape belongs to the shell while it runs, not to the window around it.
        <div dir="ltr" role="group" aria-label={title} className={cn('flex min-h-0 flex-col bg-background', className)} onKeyDown={event => typing && event.stopPropagation()}>
            {/* Kept out of session replays: a shell prints back what is typed in it, which they promise to mask. */}
            <div className="ph-no-capture relative min-h-0 flex-1 py-2.5 ps-3 pe-1">
                <TerminalScreen ref={attach} kind={kind} connect={connect} onStatus={onStatus} onKeys={withControl} className="size-full" />
                {status.state === 'connecting' && <span aria-hidden className="absolute start-3 top-3 h-3.5 w-1.5 animate-pulse bg-foreground/60" />}
            </div>
            <TerminalNotice kind={kind} status={status} onReconnect={reconnect} />
            {typing && <TerminalKeys control={control} onControl={setControl} onType={data => screen.current?.type(data)} onArrow={key => screen.current?.arrow(key)} />}
        </div>
    )
}

// A job that ended says it on its tab: only what went wrong, and a shell that is over, take a line.
function TerminalNotice({ kind, status, onReconnect }: { kind: TerminalKind; status: TerminalStatus; onReconnect: () => void }) {
    const t = useTranslations('computers.terminal')
    const errorText = useErrorText()
    const finished = status.state === 'over' && status.reason === 'ended'
    const text = status.state === 'dropped' ? t('dropped') : status.state === 'refused' ? errorText(status.refusal) : status.state === 'over' ? t(`over.${status.reason}`) : null
    const show = text !== null && !(finished && kind === 'job')
    const final = (status.state === 'refused' && status.denied) || (status.state === 'over' && status.reason === 'forbidden')
    return (
        <Appear preset="collapse" show={show} className="shrink-0">
            <div role="status" dir="auto" className="flex min-h-10 items-center justify-between gap-3 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
                <span className="min-w-0">{text}</span>
                {!final && (
                    <Button size="xs" variant="outline" className="shrink-0" onClick={onReconnect}>
                        {finished ? t('newShell') : t('reconnect')}
                    </Button>
                )}
            </div>
        </Appear>
    )
}
