import { useState } from 'react'

import { seatsAfterTopUp, topsUpAt, type AutoTopUp, type AutoTopUpChange, type AutoTopUpRule } from '@/ee/lib/billing/auto-top-up'
import { useErrorText } from '@/hooks/useErrorText'

import type { ConsoleResult } from '../types'
import { useSeatsQuote, type QuoteSeats } from '../useSeatsQuote'

export type AutoTopUpDraftInput = {
    saved: AutoTopUp
    seats: number
    activeWorkspaces: number
    onQuote: QuoteSeats
    onSave: (change: AutoTopUpChange) => Promise<ConsoleResult>
}

export type AutoTopUpDraft = ReturnType<typeof useAutoTopUpDraft>

export function useAutoTopUpDraft({ saved, seats, activeWorkspaces, onQuote, onSave }: AutoTopUpDraftInput) {
    const errorText = useErrorText()
    const [draft, setDraft] = useState<AutoTopUpRule | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const savedRule: AutoTopUpRule = { threshold: saved.threshold, batch: saved.batch, max: saved.max }
    const rule = draft ?? savedRule
    const paused = saved.enabled && saved.pausedAt !== null
    const changed = rule.threshold !== saved.threshold || rule.batch !== saved.batch || rule.max !== saved.max
    const pending = !saved.enabled || changed || paused

    // Turned on, resumed or changed with too few workspaces left, it buys at once: the button says how much.
    const nextSeats = seatsAfterTopUp(rule, seats)
    const buysNow = pending && topsUpAt(rule, seats, activeWorkspaces)
    const { quote, failed } = useSeatsQuote(buysNow ? nextSeats : seats, seats, onQuote)

    const send = async (change: AutoTopUpChange): Promise<boolean> => {
        setSaving(true)
        setError(null)
        const result = await onSave(change)
        setSaving(false)
        if (!result.ok) {
            setError(errorText(result))
            return false
        }
        setDraft(null)
        return true
    }

    return {
        rule,
        seats,
        left: Math.max(seats - activeWorkspaces, 0),
        saved,
        paused,
        limitReached: saved.enabled && !paused && seats >= saved.max,
        changed,
        pending,
        nextSeats,
        buysNow,
        dueNowCents: buysNow ? (quote?.dueNowCents ?? null) : 0,
        quoteFailed: failed,
        saving,
        error,
        set: (change: Partial<AutoTopUpRule>) => {
            setError(null)
            setDraft({ ...rule, ...change })
        },
        save: () => send({ ...rule, enabled: true }),
        // What was typed and not saved is left behind.
        turnOff: () => send({ ...savedRule, enabled: false }),
    }
}
