'use client'

import { useTranslations } from 'next-intl'
import { createContext, useContext, useEffect, useState } from 'react'

import { ElapsedTime } from '@/components/chat/ElapsedTime'
import { StepRow } from '@/components/chat/StepRow'
import { Skeleton } from '@/components/ui/skeleton'
import type { ToolIconProps } from '@/hooks/useToolDisplay'
import { screenStepView, type ScreenStepIcon } from '@/lib/chat/screen-steps'
import { BanIcon, HandIcon, LockIcon, MonitorIcon, MoonIcon, MousePointer2Icon, PauseIcon, ShieldAlertIcon } from '@/lib/icons'

// How the thread reads the capture a step took of a window, while the coworker's machine keeps it.
export const ScreenCaptureReader = createContext<((captureId: string) => Promise<string | null>) | null>(null)

const ICONS: Record<ScreenStepIcon, typeof MonitorIcon> = { monitor: MonitorIcon, pointer: MousePointer2Icon, hand: HandIcon, ban: BanIcon, lock: LockIcon, moon: MoonIcon, pause: PauseIcon, shield: ShieldAlertIcon }

// What the folded group of steps shows for this one: its glyph, and whether it was refused.
export function screenStepSummary(input: unknown, output: unknown, running: boolean): { iconProps: ToolIconProps; status: 'running' | 'done' | 'error' } {
    const view = screenStepView(input, output, running)
    return { iconProps: { icon: ICONS[view.icon] }, status: view.status }
}

function CapturePreview({ captureId }: { captureId: string }) {
    const t = useTranslations('chat.screenStep')
    const read = useContext(ScreenCaptureReader)
    const [image, setImage] = useState<string | null | undefined>(undefined)
    useEffect(() => {
        if (!read) return
        let live = true
        void read(captureId).then(found => live && setImage(found))
        return () => {
            live = false
        }
    }, [read, captureId])
    if (read && image === undefined) return <Skeleton className="aspect-[16/10] w-full max-w-72 rounded-md" />
    if (!image) return <p className="px-1.5 text-xs text-muted-foreground">{t('captureGone')}</p>
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={image} alt={t('captureAlt')} className="w-full max-w-72 rounded-md border" />
}

// One step of a coworker on a window of a linked computer, on the line every step of the thread uses.
export function ScreenStep({ input, output, running }: { input: unknown; output: unknown; running: boolean }) {
    const t = useTranslations('chat.screenStep')
    const view = screenStepView(input, output, running)
    const detail = view.detail === null ? undefined : 'text' in view.detail ? view.detail.text : t(`why.${view.detail.why}`, view.values)
    return (
        <StepRow
            iconProps={{ icon: ICONS[view.icon] }}
            label={t(`label.${view.key}`, view.values)}
            detail={detail}
            status={view.status}
            elapsed={<ElapsedTime active={running} className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground/70" />}
        >
            {view.capture ? <CapturePreview captureId={view.capture} /> : null}
        </StepRow>
    )
}
