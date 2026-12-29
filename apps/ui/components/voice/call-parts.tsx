'use client'

import { formatClock } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ComponentType } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { CaptionsIcon, MicIcon, PhoneIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type CallPhase = 'ringing' | 'listening' | 'thinking' | 'speaking'

// What a call shows at one moment. `saying` is the coworker's sentence of the moment and how many of its
// words were said, `heard` what the caller is saying; `level` (0 to 1) is whoever is talking.
export type CallViewState = {
    phase: CallPhase
    saying: string
    spokenWords: number
    heard: string
    muted: boolean
    level: number
    pickedUpAt: number | null
    problem: string | null
}

export type CallActions = {
    onMute: () => void
    onCaptions: () => void
    onEnd: () => void
    onInterrupt: () => void
}

const GLOW: Record<CallPhase, string> = {
    ringing: 'from-info/45',
    listening: 'from-brand/45',
    thinking: 'from-warning/35',
    speaking: 'from-brand/55',
}

export function useCallClock(since: number | null): string | null {
    const [now, setNow] = useState<number | null>(null)
    useEffect(() => {
        const read = () => setNow(Date.now())
        read()
        const tick = setInterval(read, 1000)
        return () => clearInterval(tick)
    }, [])
    return since === null || now === null ? null : formatClock(Math.max(0, now - since))
}

export function useCallStatus(state: CallViewState): string {
    const t = useTranslations('chat.call')
    if (state.problem) return state.problem
    if (state.muted && state.phase === 'listening') return t('muted')
    return t(state.phase === 'ringing' ? 'calling' : state.phase)
}

// The coworker's face in a light that takes the colour of the moment and swells with the voice.
export function CallFace({ agentId, phase, level, size }: { agentId: string; phase: CallPhase; level: number; size: number }) {
    return (
        <span className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            <span aria-hidden className={cn('pointer-events-none absolute rounded-full bg-radial to-transparent to-65% transition-[transform,opacity] duration-(--motion-fast) ease-standard', GLOW[phase])} style={{ width: size * 2, height: size * 2, transform: `scale(${0.8 + level * 0.35})`, opacity: 0.55 + level * 0.45 }} />
            <CoworkerFace agentId={agentId} size={size} alive mood={phase === 'thinking' ? 'working' : 'idle'} />
        </span>
    )
}

// The sentence of the moment, its words lit as they are said: the coworker's while it answers, the
// caller's own while the coworker works on it.
function captionOf(state: CallViewState): string {
    if (state.phase === 'speaking') return state.saying
    return state.phase === 'ringing' ? '' : state.heard
}

export function CallCaptions({ state, className }: { state: CallViewState; className?: string }) {
    const text = captionOf(state)
    if (!text) return null
    const speaking = state.phase === 'speaking'
    const words = text.split(' ')
    const lit = speaking ? state.spokenWords : words.length
    return (
        <p key={speaking ? `say-${text}` : 'heard'} className={cn('animate-in fade-in text-balance', className)} aria-live="polite">
            <span className={speaking ? 'text-foreground' : 'text-brand-text'}>{words.slice(0, lit).join(' ')}</span>
            <span className="text-muted-foreground/50">
                {lit > 0 && lit < words.length ? ' ' : ''}
                {words.slice(lit).join(' ')}
            </span>
        </p>
    )
}

function RoundButton({ icon: Icon, label, on, onClick }: { icon: ComponentType<{ className?: string }>; label: string; on: boolean; onClick: () => void }) {
    return (
        <TooltipLabeled label={label}>
            <Button variant="ghost" aria-label={label} aria-pressed={on} onClick={onClick} className={cn('size-8 rounded-full p-0', on ? 'bg-foreground text-background hover:bg-foreground/90 hover:text-background' : 'bg-muted text-foreground hover:bg-accent/60')}>
                <Icon className="size-4" />
            </Button>
        </TooltipLabeled>
    )
}

function HangUpButton({ onClick }: { onClick: () => void }) {
    const t = useTranslations('chat.call')
    return (
        <TooltipLabeled label={t('end')}>
            <Button aria-label={t('end')} onClick={onClick} className="size-8 rounded-full bg-destructive p-0 text-white shadow-none hover:bg-destructive/90 hover:shadow-none">
                <PhoneIcon className="size-4 rotate-135" />
            </Button>
        </TooltipLabeled>
    )
}

export function CallControls({ state, captions, actions }: { state: CallViewState; captions: boolean; actions: CallActions }) {
    const t = useTranslations('chat.call')
    return (
        <div className="flex items-center justify-center gap-1.5">
            <RoundButton icon={MicIcon} label={state.muted ? t('unmute') : t('mute')} on={state.muted} onClick={actions.onMute} />
            <HangUpButton onClick={actions.onEnd} />
            <RoundButton icon={CaptionsIcon} label={captions ? t('hideCaptions') : t('showCaptions')} on={captions} onClick={actions.onCaptions} />
        </div>
    )
}
