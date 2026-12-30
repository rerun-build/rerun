'use client'

import { welcomeProgress, type WelcomeStage } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { Progress } from '@rerun/ui/primitives'
import { CoworkerFace } from '@rerun/ui/inbox'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { cn } from '@/lib/utils'

export function useWelcomeTitle(stage: WelcomeStage, firstName: string | null): string {
    const t = useTranslations('layout.welcomeBack')
    const key = stage === 'ready' ? 'ready' : 'title'
    return firstName ? t(`${key}Named`, { name: firstName }) : t(key)
}

// One line replaces the other in place, so the screen never jumps as the wait moves on.
export function SwapText({ text, className }: { text: string; className?: string }) {
    return (
        <AnimatePresence mode="wait" initial={false}>
            <motion.span key={text} {...MOTION.rise} className={cn('block', className)}>
                {text}
            </motion.span>
        </AnimatePresence>
    )
}

export function WelcomeLine({ stage }: { stage: WelcomeStage }) {
    const t = useTranslations('layout.welcomeBack.stage')
    return <SwapText text={t(stage)} className="text-sm text-muted-foreground" />
}

export function WakeProgress({ stage, className }: { stage: WelcomeStage; className?: string }) {
    const t = useTranslations('layout.welcomeBack.stage')
    if (stage === 'failed') return null
    const share = welcomeProgress(stage)
    return <Progress value={share === null ? null : share * 100} size="sm" label={t(stage)} className={className} />
}

// Asleep, then awake with a smile that settles.
export function WakingFace({ agentId, awake, size }: { agentId: string; awake: boolean; size: number }) {
    return <CoworkerFace agentId={agentId} size={size} act={awake ? 'done' : 'asleep'} alive={awake} />
}
