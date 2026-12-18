'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

import { cn } from '../cn'
import { useKitTranslations } from '../locale'
import { MOTION } from '../motion/presets'
import { Button } from '../primitives/button'
import { GlassStatus } from '../primitives/glass-status'
import { Stripes } from '../primitives/stripes'
import { TooltipDisabledReason } from '../primitives/tooltip'

const SAVED_FOR_MS = 1600

const STRIPES_INK = 'color-mix(in oklab, var(--foreground) 6%, transparent)'

/**
 * Floats across the bottom of a form that scrolls, only while it holds changes: what was edited can be
 * saved or thrown away, then it says it saved and leaves. Put it last inside the scrolling element.
 */
export function UnsavedChangesBar({
    dirty,
    saving = false,
    error,
    saveDisabled = false,
    disabledReason,
    form,
    onSave,
    onDiscard,
    className,
}: {
    dirty: boolean
    saving?: boolean
    error?: string | null
    saveDisabled?: boolean
    disabledReason?: string
    /** The id of the form the Save button submits, when the bar sits outside it. */
    form?: string
    /** Without it, Save submits the form around the bar. */
    onSave?: () => void
    onDiscard: () => void
    className?: string
}) {
    const t = useKitTranslations()
    const justSaved = useJustSaved(saving, error)
    const saved = justSaved && !dirty
    const status = error ? 'error' : saved ? 'saved' : 'unsaved'

    return (
        <AnimatePresence>
            {/* Room under the last field, so the bar never hides it once scrolled to the end. */}
            {(dirty || saved) && <div key="room" aria-hidden className="h-20 shrink-0" />}
            {(dirty || saved) && (
                <motion.div key="bar" className={cn('pointer-events-none sticky bottom-0 z-10 h-0 shrink-0', className)}>
                    <motion.div
                        {...MOTION.lift}
                        className="pointer-events-auto absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-x-3 gap-y-1 overflow-hidden rounded-xl bg-muted p-2 ps-4 text-sm shadow-[var(--relief-subtle),0_2px_6px_-2px_rgb(0_0_0/0.12),0_10px_24px_-10px_rgb(0_0_0/0.3)] ring-1 ring-foreground/12"
                    >
                        <Stripes fade="vertical" color={STRIPES_INK} band={4} period={9} />
                        <AnimatePresence mode="popLayout" initial={false}>
                            <motion.p key={status} {...MOTION.fade} role="status" className={cn('relative flex min-h-7 min-w-0 flex-1 basis-32 items-center gap-2', status === 'error' ? 'text-destructive' : status === 'saved' ? 'text-foreground' : 'text-muted-foreground')}>
                                {saved && <GlassStatus size="xs" animated />}
                                {/* A refusal can be a sentence: it wraps rather than losing its end, even on a phone. */}
                                {error ? (
                                    <span className="min-w-0 py-1 break-words">{error}</span>
                                ) : (
                                    <span className="truncate">{saved ? t('forms.unsavedChanges.saved') : t('forms.unsavedChanges.unsaved')}</span>
                                )}
                            </motion.p>
                        </AnimatePresence>
                        {!saved && (
                            <div className="relative ms-auto flex shrink-0 items-center gap-1.5">
                                <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
                                    {t('forms.unsavedChanges.discard')}
                                </Button>
                                <TooltipDisabledReason reason={disabledReason}>
                                    <Button type={onSave ? 'button' : 'submit'} form={form} size="sm" loading={saving} disabled={saveDisabled || !!disabledReason} onClick={onSave}>
                                        {t('forms.unsavedChanges.save')}
                                    </Button>
                                </TooltipDisabledReason>
                            </div>
                        )}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

// True for a moment once a save went through: the bar says so before it leaves.
function useJustSaved(saving: boolean, error: string | null | undefined) {
    const [justSaved, setJustSaved] = useState(false)
    const [wasSaving, setWasSaving] = useState(saving)
    if (wasSaving !== saving) {
        setWasSaving(saving)
        setJustSaved(!saving && !error)
    }

    useEffect(() => {
        if (!justSaved) return
        const timer = setTimeout(() => setJustSaved(false), SAVED_FOR_MS)
        return () => clearTimeout(timer)
    }, [justSaved])

    return justSaved
}
