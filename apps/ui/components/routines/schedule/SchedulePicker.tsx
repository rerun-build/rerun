'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Field } from '@/components/ui/field'
import { PanelList } from '@/components/ui/panel-list'
import { Segmented } from '@/components/ui/segmented'

import { CustomRule } from './CustomRule'
import { DateField, DayOfMonthSelect, DayToggles, DescribeField, MinuteSelect, NextRun, RepeatSelect, TimeField } from './parts'
import { useManualSchedule, type SchedulePickerProps } from './useManualSchedule'

// Everything in the form, nothing to open: the sentence fills the controls under it.
export function SchedulePicker(props: SchedulePickerProps) {
    const { timezone, now, disabled, onChange, onDescribe } = props
    const { manual, patch, setOnce, today, nextRun } = useManualSchedule(props)
    const t = useTranslations('agent.agentPanelScheduled.picker')
    const once = manual.kind === 'once'
    const controls = { manual, patch, disabled }

    return (
        <Field label={t('when')}>
            <PanelList>
                <div className="flex flex-col gap-3 p-3">
                    <DescribeField onDescribe={onDescribe} onRead={onChange} disabled={disabled} />
                    <Segmented
                        label={t('when')}
                        value={once ? 'once' : 'repeats'}
                        disabled={disabled}
                        onChange={mode => {
                            if (mode === 'once') setOnce()
                            else if (once) patch({ kind: 'weekly' })
                        }}
                        options={[
                            { value: 'once', label: t('once') },
                            { value: 'repeats', label: t('repeats') },
                        ]}
                    />
                </div>
                <AnimatedSize>
                    <AnimatePresence mode="popLayout" initial={false}>
                        <motion.div key={manual.kind} {...MOTION.fade} className="flex flex-col gap-2 px-3 pb-3">
                            {once ? (
                                <Row label={t('date')}>
                                    <DateField {...controls} today={today} />
                                </Row>
                            ) : (
                                <Row label={t('repeats')}>
                                    <RepeatSelect {...controls} />
                                </Row>
                            )}
                            {manual.kind === 'weekly' && <DayToggles {...controls} />}
                            {manual.kind === 'monthly' && (
                                <Row label={t('dayOfMonth')}>
                                    <DayOfMonthSelect {...controls} />
                                </Row>
                            )}
                            {manual.kind === 'custom' ? (
                                <CustomRule cron={manual.cron} everyWeeks={manual.everyWeeks} />
                            ) : (
                                <Row label={manual.kind === 'hourly' ? t('minute') : t('time')}>
                                    {manual.kind === 'hourly' ? <MinuteSelect {...controls} /> : <TimeField {...controls} />}
                                </Row>
                            )}
                        </motion.div>
                    </AnimatePresence>
                </AnimatedSize>
                {nextRun !== undefined && <NextRun run={nextRun} timezone={timezone} now={now} className="border-t border-border/60 px-3 py-2.5" />}
            </PanelList>
        </Field>
    )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">{label}</span>
            {children}
        </div>
    )
}
