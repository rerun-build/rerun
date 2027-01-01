'use client'

import { ChoiceCards } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { PanelRadioGroup } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import type { ComponentType } from 'react'

import { PanelRow } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'

export function StepHeading({ title, lead }: { title: string; lead: string }) {
    return (
        <div className="space-y-2.5">
            <h1 className="text-4xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-[2.75rem]">{title}</h1>
            <p className="text-base text-pretty text-muted-foreground">{lead}</p>
        </div>
    )
}

// What Continue waits for, under the field it is about.
export function StepNote({ id, note }: { id?: string; note: string | null }) {
    return (
        <AnimatedSize>
            <AnimatePresence mode="popLayout" initial={false}>
                {note && (
                    <motion.p key={note} id={id} {...MOTION.fade} role="alert" className="pt-0.5 text-xs text-pretty text-destructive">
                        {note}
                    </motion.p>
                )}
            </AnimatePresence>
        </AnimatedSize>
    )
}

const CARDS =
    'grid-cols-2 max-sm:hidden sm:grid-flow-row [&>button]:rounded-xl [&>button]:bg-background [&>button]:px-3.5 [&>button]:py-3 [&>button]:shadow-[0_1px_2px_rgb(0_0_0/0.04),0_10px_24px_-14px_rgb(0_0_0/0.18)] [&>button>span:last-child>span]:truncate dark:[&>button]:bg-muted/40'

type StepChoice<Value extends string> = { value: Value; label: string; icon: ComponentType<{ className?: string }>; muted?: boolean }

type StepChoicesProps<Value extends string> = { label: string; choices: StepChoice<Value>[]; value: Value | null; onChange: (value: Value) => void }

// One answer among a few, none picked at first: cards from `sm`, the rows of a list on a phone.
export function StepChoices<Value extends string>({ label, choices, value, onChange }: StepChoicesProps<Value>) {
    return (
        <>
            <ChoiceCards<Value | ''>
                label={label}
                value={value ?? ''}
                onChange={next => next !== '' && onChange(next)}
                className={CARDS}
                options={choices.map(({ value: option, label: text, icon: Icon, muted }) => ({ value: option, label: text, visual: <Icon className={cn('mb-2.5 size-[1.125rem]', muted && 'text-muted-foreground')} /> }))}
            />
            <PanelRadioGroup label={label} empty={value === null} className="sm:hidden">
                {choices.map(({ value: option, label: text, icon }) => (
                    <PanelRow key={option} icon={icon} title={text} checked={value === option} onClick={() => onChange(option)} />
                ))}
            </PanelRadioGroup>
        </>
    )
}
