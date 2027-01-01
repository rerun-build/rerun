'use client'

import { MOTION } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import type { VoiceDraftState } from './voice-draft'

const TONES = { offline: 'neutral', ready: 'orange', sending: 'brand' } as const

export function VoiceDraftBadge({ state }: { state: VoiceDraftState }) {
    const t = useTranslations('chat.voice.draft')
    return (
        <span role="status" className="relative flex shrink-0">
            <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={state} {...MOTION.fade} className="flex">
                    <Badge size="xs" tone={TONES[state]} shimmer={state === 'sending'}>
                        {t(state)}
                    </Badge>
                </motion.span>
            </AnimatePresence>
        </span>
    )
}
