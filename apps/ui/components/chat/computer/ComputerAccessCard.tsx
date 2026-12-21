'use client'

import { screenAppName, type ComputerAccessDecision, type ComputerAccessRequest, type ScreenGrantDuration } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { Icon, ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { ComputerHandle } from '@/components/computers/ComputerBits'
import { Button } from '@/components/ui/button'
import { GlobeIcon, MonitorIcon, MousePointer2Icon, ShieldAlertIcon } from '@/lib/icons'

import { ScreenAccessActions } from './ScreenAccessActions'

// What "Always allow" would keep, when the card offers it: a program or a folder; never the screen,
// whose card keeps a window for longer instead. `warning` says what keeping it gives away (an interpreter runs any code).
export type ComputerAccessAlways = { rule: string; label: string; warning?: string }

// The window a request for the screen is about: the one the engine found open, else the one the
// coworker named.
export type ScreenWindowShown = { app: string; title: string }

type ComputerAccessCardProps = {
    request: ComputerAccessRequest
    always?: ComputerAccessAlways | null
    warning?: string
    window?: ScreenWindowShown | null
    // Who asks, for a request for the screen: "Julia wants to use Chrome on #lea-mbp".
    coworkerName?: string
    // A request for one window offers a yes for an hour, until tonight or always, behind the arrow of Allow once.
    screenDurations?: boolean
    routinesOff?: boolean
    onSubmit: (decision: Omit<ComputerAccessDecision, 'computer'> & { screenFor?: ScreenGrantDuration }) => void
}

const BROWSERS = new Set(['google chrome', 'chrome', 'safari', 'firefox', 'arc', 'microsoft edge', 'brave browser', 'opera', 'vivaldi', 'chromium'])

function WindowRow({ window }: { window: ScreenWindowShown }) {
    const t = useTranslations('chat.computerAccess')
    const Glyph = BROWSERS.has(window.app.trim().toLowerCase()) ? GlobeIcon : MonitorIcon
    return (
        <div className="flex items-center gap-2.5 rounded-md border bg-background px-2.5 py-2">
            <Icon size="sm" tone="cyan" icon={Glyph} />
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{window.app}</p>
                {window.title && <p className="truncate text-xs text-muted-foreground">{window.title}</p>}
            </div>
            <span className="shrink-0 text-[11px] text-muted-foreground">{t('onlyThisWindow')}</span>
        </div>
    )
}

// The card of `request_computer_access`, in the family of the approval block: the same orange beam
// and shield, each command in a code block, Deny and Allow. For the screen, the one window the
// coworker will use, and how to take the mouse and keyboard back.
export function ComputerAccessCard({ request, always, warning, window, coworkerName, screenDurations, routinesOff, onSubmit }: ComputerAccessCardProps) {
    const t = useTranslations('chat.computerAccess')
    const [submitted, setSubmitted] = useState(false)
    // Answering twice starts two runs on the same conversation: the latch has to be a ref.
    const submittedRef = useRef(false)
    const screen = request.screen && request.commands.length === 0 && request.paths.length === 0
    const shownWindow = window ?? (request.window ? { app: request.window.app, title: request.window.title ?? '' } : null)
    const lines = request.commands.length > 0 ? request.commands : request.paths
    const title = screen ? 'titleScreen' : request.commands.length > 1 ? 'titleCommands' : request.commands.length === 1 ? 'titleCommand' : 'titleFiles'

    const decide = (decision: Omit<ComputerAccessDecision, 'computer'> & { screenFor?: ScreenGrantDuration }) => {
        if (submittedRef.current) return
        submittedRef.current = true
        setSubmitted(true)
        onSubmit(decision)
    }

    return (
        <div className="@container relative space-y-2.5 overflow-hidden rounded-lg px-4 pt-3 pb-4" data-hitl="computer">
            <BorderBeam animated pattern="arcs" tone="orange" glow width={1} duration={7} />
            <div className="flex items-center gap-2.5 text-sm">
                <Icon size="sm" tone="orange" icon={screen ? MousePointer2Icon : ShieldAlertIcon} className="bg-warning/10 text-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {screen && shownWindow
                        ? t.rich('titleWindow', { coworker: coworkerName || 'none', app: screenAppName(shownWindow.app), computer: () => <ComputerHandle handle={request.computer} /> })
                        : t.rich(title, { count: lines.length, computer: () => <ComputerHandle handle={request.computer} /> })}
                </span>
            </div>
            {request.reason && <p className="text-sm text-foreground">{request.reason}</p>}
            {screen && shownWindow && <WindowRow window={shownWindow} />}
            {screen && shownWindow && <p className="text-xs text-muted-foreground">{t('screenNote')}</p>}
            {request.cwd && request.commands.length > 0 && <p className="font-mono text-xs break-all text-muted-foreground">{t('inFolder', { folder: request.cwd })}</p>}
            {lines.length > 0 && (
                <ScrollFade className="max-h-[22vh] rounded bg-background">
                    <div className="divide-y divide-border/60">
                        {lines.map((command, index) => (
                            <code key={index} className="block px-2 py-1.5 font-mono text-xs break-all whitespace-pre-wrap text-foreground">
                                {command}
                            </code>
                        ))}
                    </div>
                </ScrollFade>
            )}
            {(warning ?? always?.warning) && <p className="text-xs text-warning">{warning ?? always?.warning}</p>}
            {screen && shownWindow && screenDurations ? (
                <ScreenAccessActions app={screenAppName(shownWindow.app)} disabled={submitted} routinesOff={routinesOff} onDeny={() => decide({ decision: 'declined' })} onAllow={duration => decide({ decision: 'approved', screenFor: duration })} />
            ) : (
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button size="sm" variant="destructive" disabled={submitted} onClick={() => decide({ decision: 'declined' })} data-hitl="decline">
                        {t('deny')}
                    </Button>
                    {always && (
                        <Button size="sm" variant="outline" disabled={submitted} onClick={() => decide({ decision: 'approved', always: always.rule })}>
                            {always.label}
                        </Button>
                    )}
                    <Button size="sm" disabled={submitted} onClick={() => decide({ decision: 'approved' })} data-hitl="approve">
                        {t('allow')}
                    </Button>
                </div>
            )}
        </div>
    )
}
