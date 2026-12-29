'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { SquareIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { stopReading, useReadingLevel } from '@/lib/voice/reading'

const BAR_SHAPE = [0.55, 1, 0.7]

// Three bars that follow the voice (`level`, 0 to 1), low and still when it pauses.
function VoiceBars({ level, className }: { level: number; className?: string }) {
    return (
        <span aria-hidden className={cn('flex h-3 items-center gap-0.5', className)}>
            {BAR_SHAPE.map((shape, bar) => (
                <span key={bar} className="h-full w-0.5 origin-center rounded-full bg-current transition-transform duration-(--motion-fast) ease-standard" style={{ transform: `scaleY(${0.25 + level * shape * 0.75})` }} />
            ))}
        </span>
    )
}

// Under the bubble being read aloud, with Stop.
function ReadingChip({ level, onStop }: { level: number; onStop: () => void }) {
    const t = useTranslations('chat.readAloud')
    return (
        <motion.div {...MOTION.rise} className="mt-1 inline-flex items-center gap-1.5 self-start rounded-full border border-border bg-background py-0.5 ps-2.5 pe-0.5 text-xs text-brand-text">
            <VoiceBars level={level} />
            <span className="text-muted-foreground">{t('reading')}</span>
            <Button variant="ghost" size="xs" className="h-5 rounded-full px-2 text-xs" onClick={onStop}>
                <SquareIcon className="size-2.5 fill-current" />
                {t('stop')}
            </Button>
        </motion.div>
    )
}

// The chip of the reading going on in the page, moving with its voice.
export function LiveReadingChip() {
    return <ReadingChip level={useReadingLevel()} onStop={stopReading} />
}
