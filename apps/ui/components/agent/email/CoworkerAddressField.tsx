'use client'

import { COWORKER_ADDRESS_CHECK_DELAY_MS, COWORKER_ADDRESS_RETRY_MS, coworkerAddressStatusOf, typedLocalPart, type CheckCoworkerAddress, type CoworkerAddressStatus } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus, SpinnerIcon } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

// Asked once the typing pauses, and again a moment later when the check did not answer: what came back
// for an older text is never shown for the new one.
export function useAddressAvailability(localPart: string, check: CheckCoworkerAddress): CoworkerAddressStatus {
    const [answer, setAnswer] = useState<{ localPart: string; availability: CoworkerAddressStatus } | null>(null)
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        if (!localPart) return
        let live = true
        let retry: ReturnType<typeof setTimeout> | undefined
        const timer = setTimeout(() => {
            check(localPart)
                .catch(() => null)
                .then(answered => {
                    if (!live) return
                    setAnswer({ localPart, availability: coworkerAddressStatusOf(answered) })
                    if (!answered) retry = setTimeout(() => setAttempt(count => count + 1), COWORKER_ADDRESS_RETRY_MS)
                })
        }, COWORKER_ADDRESS_CHECK_DELAY_MS)
        return () => {
            live = false
            clearTimeout(timer)
            clearTimeout(retry)
        }
    }, [localPart, check, attempt])
    if (!localPart) return { status: 'idle' }
    return answer?.localPart === localPart ? answer.availability : { status: 'checking' }
}

/** A coworker's address, typed in front of its domain, with whether it is free and what else is. */
// The status sits in the field, after the domain; that the address stays is said on hover of it. Under
// the field, only what else is free when the address is taken.
export function CoworkerAddressField({ label, value, onChange, domain, availability, onSubmit }: { label: string; value: string; onChange: (localPart: string) => void; domain: string; availability: CoworkerAddressStatus; onSubmit?: () => void }) {
    const t = useTranslations('agent.coworkerEmail')
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{label}</span>
            <InputGroup>
                <InputGroupInput
                    value={value}
                    onChange={event => onChange(typedLocalPart(event.target.value))}
                    onKeyDown={event => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing || !onSubmit) return
                        event.preventDefault()
                        onSubmit()
                    }}
                    aria-label={t('addressInput')}
                    aria-invalid={availability.status === 'taken'}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    inputMode="email"
                    className="min-w-[6ch] pe-0 font-mono text-sm"
                />
                <InputGroupAddon align="inline-end" className="max-w-1/2 min-w-0 shrink font-mono text-sm font-normal">
                    <span className="truncate">@{domain}</span>
                    <StatusIcon availability={availability} />
                </InputGroupAddon>
            </InputGroup>
            <Suggestions availability={availability} domain={domain} onPick={onChange} />
        </div>
    )
}

// A button, so a touch screen opens on a tap what a mouse reads on hover.
function StatusIcon({ availability }: { availability: CoworkerAddressStatus }) {
    const t = useTranslations('agent.coworkerEmail')
    const [open, setOpen] = useState(false)
    if (availability.status === 'idle') return null
    const text = availability.status === 'available' ? t('availability.availableForGood') : t(`availability.${availability.status}`)
    return (
        <Tooltip open={open} onOpenChange={setOpen}>
            <TooltipTrigger asChild>
                <button type="button" className="flex cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={text} onClick={() => setOpen(true)}>
                    <AnimatePresence initial={false} mode="popLayout">
                        <motion.span key={availability.status} {...MOTION.fade} className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
                            {availability.status === 'checking' && <SpinnerIcon size={14} className="animate-spin" />}
                            {availability.status === 'available' && <GlassStatus size="sm" tone="success" animated />}
                            {availability.status === 'taken' && <GlassStatus size="sm" tone="destructive" animated />}
                            {availability.status === 'failed' && <GlassStatus size="sm" tone="warning" animated />}
                        </motion.span>
                    </AnimatePresence>
                </button>
            </TooltipTrigger>
            <TooltipContent>{text}</TooltipContent>
        </Tooltip>
    )
}

function Suggestions({ availability, domain, onPick }: { availability: CoworkerAddressStatus; domain: string; onPick: (localPart: string) => void }) {
    const t = useTranslations('agent.coworkerEmail')
    const suggestions = availability.status === 'taken' ? availability.suggestions : []
    return (
        <AnimatePresence initial={false}>
            {suggestions.length > 0 && (
                <motion.div {...MOTION.fade} className="flex flex-wrap items-center gap-1.5" aria-live="polite">
                    {suggestions.map(suggestion => (
                        <Button key={suggestion} type="button" size="xs" variant="outline" className="rounded-full font-mono" aria-label={t('pick', { address: `${suggestion}@${domain}` })} onClick={() => onPick(suggestion)}>
                            {suggestion}
                        </Button>
                    ))}
                </motion.div>
            )}
        </AnimatePresence>
    )
}
