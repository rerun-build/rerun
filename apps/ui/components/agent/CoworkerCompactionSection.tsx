'use client'

import { agentSupportsCompactionAction, saveAgentCompactionAction } from '@/app/api/_actions/agent-compaction.actions'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import type { EngineAgentDetail } from '@/lib/engine/types'
import { CLAUDE_DEFAULT_TRIGGER_TOKENS, COMPACTION_TRIGGER_MAX_TOKENS, COMPACTION_TRIGGER_MIN_TOKENS, COMPACTION_TRIGGER_STEP_TOKENS, compactionTriggerTokensSchema } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'

const range = { min: COMPACTION_TRIGGER_MIN_TOKENS, max: COMPACTION_TRIGGER_MAX_TOKENS, step: COMPACTION_TRIGGER_STEP_TOKENS }

type Props = { agentId: string; detail: EngineAgentDetail; manageReason?: string }

export function CoworkerCompactionSection({ agentId, detail, manageReason }: Props) {
    const [support, setSupport] = useState<{ agentId: string; enabled: boolean } | null>(null)
    useEffect(() => {
        let current = true
        void agentSupportsCompactionAction(agentId)
            .catch(() => false)
            .then(enabled => {
                if (current) setSupport({ agentId, enabled })
            })
        return () => {
            current = false
        }
    }, [agentId])

    if (support?.agentId !== agentId) return <Skeleton className="h-16 w-full" />
    if (!support.enabled) return null
    return <CompactionEditor key={agentId} agentId={agentId} detail={detail} manageReason={manageReason} />
}

function CompactionEditor({ agentId, detail, manageReason }: Props) {
    const t = useTranslations('agent.coworkerCompaction')
    const settings = useTranslations('agent.agentPanelSettings')
    const locale = useLocale()
    const errorText = useErrorText()
    const headingId = useId()
    const helperId = useId()
    const errorId = useId()
    const disabled = Boolean(manageReason)
    const initial = detail.config.compactionTriggerTokens ?? null
    const [draft, setDraft] = useState<string | null>(initial === null ? null : String(initial))
    const saved = useRef(initial)
    const queue = useRef(Promise.resolve())
    const revision = useRef(0)
    const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)

    function flush() {
        if (!pending.current) return
        clearTimeout(pending.current.timer)
        pending.current.save()
        pending.current = null
    }
    useEffect(() => flush, [])

    // Coalesce a drag into one write. A slow reply must never roll back a more recent edit.
    function change(value: string | null, immediate = false) {
        if (disabled) return
        setDraft(value)
        const edit = ++revision.current
        if (pending.current) clearTimeout(pending.current.timer)
        pending.current = null
        const parsed = compactionTriggerTokensSchema.safeParse(value === null ? null : Number(value))
        if (!parsed.success) return
        const save = () => {
            queue.current = queue.current.then(async () => {
                const result = await saveAgentCompactionAction(agentId, parsed.data).catch(() => null)
                if (result?.success) {
                    saved.current = parsed.data
                    return
                }
                if (edit === revision.current) setDraft(saved.current === null ? null : String(saved.current))
                toast.error(result ? errorText(result, settings('saveFailed')) : settings('saveFailed'))
            })
        }
        if (immediate) save()
        else pending.current = { timer: setTimeout(flush, 300), save }
    }

    const auto = draft === null
    const valid = !auto && compactionTriggerTokensSchema.safeParse(Number(draft)).success
    const tokens = valid ? Number(draft) : CLAUDE_DEFAULT_TRIGGER_TOKENS
    const formatted = (value: number) => formatNumber(value, locale)
    const label = (value: number) => t('valueTokens', { tokens: formatted(value) })

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id={headingId} className="text-sm font-medium text-muted-foreground">
                    {t('title')}
                </h3>
                {(auto || valid) && (
                    <Badge size="xs" tone={auto ? 'neutral' : 'brand'} className="tabular-nums">
                        {auto ? t('auto') : label(tokens)}
                    </Badge>
                )}
            </div>
            <TooltipDisabledReason reason={manageReason} className="flex w-full flex-col">
                <div className="flex flex-col gap-2.5">
                    <Segmented<'auto' | 'custom'>
                        label={t('modeLabel')}
                        value={auto ? 'auto' : 'custom'}
                        disabled={disabled}
                        onChange={mode => {
                            if ((mode === 'auto') !== auto) change(mode === 'auto' ? null : String(CLAUDE_DEFAULT_TRIGGER_TOKENS), true)
                        }}
                        options={[
                            { value: 'auto', label: t('auto') },
                            { value: 'custom', label: t('custom') },
                        ]}
                    />
                    {!auto && (
                        <>
                            <div>
                                <input {...range} type="range" disabled={disabled} value={tokens} onChange={e => change(e.target.value)} aria-label={t('sliderLabel')} aria-valuetext={label(tokens)} aria-describedby={helperId} className="h-6 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50" />
                                <div aria-hidden className="flex justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                                    <span>{label(range.min)}</span>
                                    <span>{label(range.max)}</span>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <InputGroup className="h-8 min-w-36 flex-1">
                                    <InputGroupInput
                                        {...range}
                                        type="number"
                                        inputMode="numeric"
                                        value={draft}
                                        disabled={disabled}
                                        aria-label={t('inputLabel')}
                                        aria-invalid={!valid || undefined}
                                        aria-describedby={valid ? helperId : `${errorId} ${helperId}`}
                                        onChange={e => change(e.target.value)}
                                        onBlur={flush}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault()
                                                flush()
                                            }
                                        }}
                                        className="h-8 text-xs tabular-nums"
                                    />
                                    <InputGroupAddon align="inline-end">
                                        <InputGroupText aria-hidden className="text-xs">
                                            {t('tokensUnit')}
                                        </InputGroupText>
                                    </InputGroupAddon>
                                </InputGroup>
                                <Button type="button" size="xs" variant="ghost" disabled={disabled} onClick={() => change(null, true)}>
                                    {t('reset')}
                                </Button>
                            </div>
                            {!valid && (
                                <p id={errorId} role="alert" className="text-xs text-destructive">
                                    {t('invalid', { step: formatted(range.step), min: formatted(range.min), max: formatted(range.max) })}
                                </p>
                            )}
                        </>
                    )}
                </div>
            </TooltipDisabledReason>
            <p id={helperId} className="text-xs text-muted-foreground">
                {t('helper', { defaultTokens: formatted(CLAUDE_DEFAULT_TRIGGER_TOKENS) })}
            </p>
        </section>
    )
}
