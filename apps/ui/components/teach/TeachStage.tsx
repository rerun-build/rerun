'use client'

import { BorderBeam } from '@rerun/ui'
import { Appear } from '@rerun/ui/motion'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

type TeachStageProps = {
    screen: ReactNode
    notch?: ReactNode
    recording: boolean
    // The steps, in a column beside the screen; under it on a narrow window.
    aside?: ReactNode
}

// The coworker's screen while a person shows it a task: a red edge says everything done in it is noted.
export function TeachStage({ screen, notch, recording, aside }: TeachStageProps) {
    return (
        <div className="@container flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-popover @2xl:flex-row">
                <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-muted/40">
                    {screen}
                    <Appear preset="fade" show={recording} className="pointer-events-none absolute inset-0">
                        <BorderBeam pattern="ring" tone="red" width={2} radius="0" />
                    </Appear>
                    {notch}
                </div>
                {aside && <aside className={cn('flex shrink-0 flex-col border-border max-@2xl:border-t @2xl:h-auto @2xl:w-72 @2xl:border-s', recording ? 'h-2/5' : 'h-3/4')}>{aside}</aside>}
            </div>
        </div>
    )
}
