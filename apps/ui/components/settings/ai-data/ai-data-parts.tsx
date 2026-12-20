'use client'

import type { AiDataSettings, AiHelper, CoworkersOffRegion } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ComponentType } from 'react'

import { CalendarClockIcon, CompassIcon, FileSearchIcon, ShieldCheckIcon, SparkleIcon } from '@/lib/icons'

export type AiDataProps = {
    value: AiDataSettings
    onChange: (next: AiDataSettings) => void
    // A member who is not an admin.
    disabledReason?: string
    // A workspace whose organization decides.
    managedBy?: string
    // The coworkers whose model a regional route does not offer, by route.
    offRegion?: CoworkersOffRegion
    // When a choice was last saved: "Saved" shows beside the group's title for a moment.
    savedAt?: number
}

export const AI_HELPER_ICON: Record<AiHelper, ComponentType<{ className?: string }>> = {
    screen: ShieldCheckIcon,
    routing: CompassIcon,
    checkins: CalendarClockIcon,
    industry: FileSearchIcon,
    ideas: SparkleIcon,
}

export function useLock({ disabledReason, managedBy }: Pick<AiDataProps, 'disabledReason' | 'managedBy'>) {
    const t = useTranslations('workspace.aiData')
    return disabledReason ?? (managedBy ? t('managed', { organization: managedBy }) : undefined)
}

const SAVED_MARK_MS = 1600

// "Saved", beside a group's title for a moment after each choice: the page has no Save button. Each new
// `at` mounts a fresh mark, so the one shown when the page opened never lights up.
export function SavedMark({ at }: { at: number | undefined }) {
    const [opened] = useState(at)
    return at === undefined || at === opened ? null : <SavedFlash key={at} />
}

function SavedFlash() {
    const t = useTranslations('workspace.aiData')
    const [shown, setShown] = useState(true)
    useEffect(() => {
        const timer = setTimeout(() => setShown(false), SAVED_MARK_MS)
        return () => clearTimeout(timer)
    }, [])
    return (
        <AnimatePresence>
            {shown && (
                <motion.span {...MOTION.fade} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <GlassStatus size="xs" animated />
                    {t('saved')}
                </motion.span>
            )}
        </AnimatePresence>
    )
}
