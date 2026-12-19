'use client'

import type { McpLaunch } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus, Icon } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ShieldAlertIcon } from '@/lib/icons'

import { ComputerHandle } from './ComputerBits'
import { McpLaunchCommand } from './McpLaunchCommand'

export type McpLaunchDecision = 'approved' | 'declined'

// The card waits in the chat of the coworker that needs the server, in the family of the computer
// approval card (orange beam, shield). Its only yes is this launch: no program to keep, and no yes at
// all without a launch to show. `onDecide` answers false when the yes could not be kept: the card stays
// open to try again.
export function McpLaunchCard({ server, launch, computer, onDecide }: { server: string; launch: McpLaunch | null; computer: string; onDecide: (decision: McpLaunchDecision) => Promise<boolean> }) {
    const t = useTranslations('computers.mcpLaunch')
    const [shown, setShown] = useState<McpLaunchDecision | undefined>()
    const [pending, setPending] = useState<McpLaunchDecision | null>(null)
    const answered = useRef(false)

    const decide = async (decision: McpLaunchDecision) => {
        if (answered.current) return
        answered.current = true
        setPending(decision)
        const kept = await onDecide(decision).catch(() => false)
        setPending(null)
        if (kept) setShown(decision)
        else answered.current = false
    }

    return (
        <motion.div {...MOTION.rise} className="@container relative space-y-2.5 overflow-hidden rounded-lg px-4 pt-3 pb-4">
            {!shown && <BorderBeam animated pattern="arcs" tone="orange" glow width={1} duration={7} />}
            <div className="flex items-center gap-2.5 text-sm">
                <Icon size="sm" tone="orange" icon={ShieldAlertIcon} className="bg-warning/10 text-foreground" />
                <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere] text-foreground">{t.rich('title', { server, computer: () => <ComputerHandle handle={computer} /> })}</span>
            </div>
            {launch && <McpLaunchCommand launch={launch} />}
            {!shown && launch && <p className="text-xs text-muted-foreground">{t('exact')}</p>}
            <AnimatePresence mode="wait" initial={false}>
                {shown ? (
                    <motion.div key="decided" {...MOTION.fade} className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
                        {shown === 'approved' && <GlassStatus size="xs" animated />}
                        {shown === 'approved' ? t('allowed') : t('denied')}
                    </motion.div>
                ) : (
                    <motion.div key="actions" {...MOTION.fade} className="flex flex-wrap items-center justify-end gap-2">
                        <Button size="sm" variant="destructive" disabled={pending !== null} onClick={() => void decide('declined')}>
                            {t('deny')}
                        </Button>
                        {launch && (
                            <Button size="sm" disabled={pending !== null} loading={pending === 'approved'} onClick={() => void decide('approved')}>
                                {t('allow')}
                            </Button>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    )
}
