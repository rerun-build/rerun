'use client'

import { terminalKind } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { openTerminalAction } from '@/app/api/_actions/terminal.actions'
import { FloatingWindow } from '@/components/browser/FloatingWindow'
import { WindowTabs } from '@/components/browser/WindowTabs'
import type { WindowPlace } from '@/components/files/file-window/placement'
import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { SessionGlyph } from './SessionGlyph'
import { TerminalView } from './TerminalView'
import type { TerminalSession, TerminalStatus } from './types'

type TerminalWindowProps = {
    sessions: TerminalSession[]
    activeId: string
    onActiveChange: (id: string) => void
    onNewShell: () => void
    onCloseSession: (id: string) => void
    onStatus: (id: string, status: TerminalStatus) => void
    onClose: () => void
    onFocus: () => void
    minimized: boolean
    onMinimizedChange: (minimized: boolean) => void
    focusKey: number
    zIndex: number
    place: WindowPlace
}

// A window beside the chat, a tab per job and per shell. Each one runs until its tab is closed, also
// while another is on screen.
export function TerminalWindow({ sessions, activeId, onActiveChange, onNewShell, onCloseSession, onStatus, focusKey, place, ...frame }: TerminalWindowProps) {
    const t = useTranslations('computers.terminal')
    const active = sessions.find(({ id }) => id === activeId) ?? sessions[0]
    return (
        <FloatingWindow
            {...frame}
            title={active.title}
            icon={<SessionGlyph session={active} />}
            pillEnd={sessions.length > 1 ? <span className="text-muted-foreground tabular-nums">{`+${sessions.length - 1}`}</span> : undefined}
            initialOffset={place.offset}
            pillOffset={place.pill}
            initialSize={place.size}
            width="100%"
            bar={
                <>
                    <WindowTabs tabs={sessions.map(session => ({ id: session.id, title: session.title, icon: <SessionGlyph session={session} /> }))} activeId={active.id} onSelect={onActiveChange} onClose={onCloseSession} />
                    <TooltipLabeled label={t('newShell')}>
                        <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={t('newShell')} onClick={onNewShell}>
                            <PlusIcon />
                        </Button>
                    </TooltipLabeled>
                </>
            }
        >
            {({ moving, hidden }) => (
                <div className={cn('relative min-h-0', place.size ? 'flex-1' : 'h-[20rem]', moving && 'pointer-events-none', hidden && 'hidden')}>
                    {sessions.map(session => (
                        <TerminalView
                            key={session.id}
                            kind={terminalKind(session.target)}
                            title={session.title}
                            status={session.status}
                            connect={() => openTerminalAction(session.target)}
                            onStatus={status => onStatus(session.id, status)}
                            focusKey={session === active && !hidden ? focusKey : undefined}
                            className={cn('absolute inset-0 transition-opacity duration-(--motion-fast) ease-standard', session !== active && 'invisible opacity-0')}
                        />
                    ))}
                </div>
            )}
        </FloatingWindow>
    )
}
