'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'

import { AGENTS } from '@/components/demo/northwind'
import { Button } from '@/components/ui/button'

import { TourLayer } from './TourLayer'

const FACES = AGENTS.slice(0, 5)

/** Where the tour ends: the trial, or the app left open to explore. */
export function TourEnd({ zoom, onLeave, onTrial }: { zoom: number; onLeave: () => void; onTrial: () => void }) {
    const t = useTranslations('workspaceView.tour')
    return (
        <TourLayer>
            <motion.div {...MOTION.fade} className="absolute inset-0 bg-black/60" />
            <div className="absolute inset-0 grid place-items-center">
                <motion.div {...MOTION.pop} role="dialog" aria-label={t('end.title')} style={{ zoom }} className="relative isolate w-88 overflow-hidden rounded-2xl bg-popover text-center text-popover-foreground shadow-lg ring-1 ring-foreground/10">
                    <div className="flex justify-center gap-1.5 pt-7">
                        {FACES.map(agent => (
                            <CoworkerFace key={agent.id} agentId={agent.id} size={40} alive />
                        ))}
                    </div>
                    <div className="flex flex-col gap-2 p-5">
                        <h2 className="text-lg font-medium text-balance">{t('end.title')}</h2>
                        <p className="mb-3 text-sm text-muted-foreground">{t('end.line')}</p>
                        <Button size="lg" onClick={onTrial} autoFocus>
                            {t('end.trial')}
                        </Button>
                        <Button size="lg" variant="ghost" onClick={onLeave}>
                            {t('end.explore')}
                        </Button>
                    </div>
                </motion.div>
            </div>
        </TourLayer>
    )
}
