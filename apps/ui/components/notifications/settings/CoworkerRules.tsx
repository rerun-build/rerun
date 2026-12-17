'use client'

import { Button } from '@/components/ui/button'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { CoworkerOption } from '@/hooks/useCoworkerOptions'
import { CalendarClock, Plus, XIcon } from '@/lib/icons'
import { COWORKER_MODES, DEFAULT_COWORKER_RULE, hasOwnRule, resetRule, type CoworkerMode, type CoworkerRule } from '@/lib/notifications/prefs'
import { cn } from '@/lib/utils'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export type CoworkerPickerProps = { exclude: string[]; onPick: (agentId: string) => void }

export function CoworkerAvatar({ id, size = 20, className }: { id: string; size?: number; className?: string }) {
    return (
        <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted/60', className)} style={{ width: size + 8, height: size + 8 }}>
            <AgentBuddy agentId={id} size={size} animated={false} facing="right" />
        </span>
    )
}

type CoworkerRulesProps = {
    coworkers: CoworkerOption[]
    rules: Record<string, CoworkerRule>
    onChange: (agentId: string, rule: CoworkerRule) => void
    /** Listed even while it has no rule of its own, and scrolled into view. */
    pinnedId?: string | null
    renderPicker: (props: CoworkerPickerProps) => ReactNode
}

export function CoworkerRules({ coworkers, rules, onChange, pinnedId, renderPicker }: CoworkerRulesProps) {
    const t = useTranslations('notifications.settings')
    const [adding, setAdding] = useState(false)
    const list = useRef<HTMLDivElement>(null)
    const ruleOf = (id: string) => rules[id] ?? DEFAULT_COWORKER_RULE
    const listed = coworkers.filter(c => c.id === pinnedId || hasOwnRule(ruleOf(c.id)))
    const exclude = listed.map(c => c.id)
    const nothingToAdd = listed.length === coworkers.length

    const pinnedIndex = listed.findIndex(c => c.id === pinnedId)
    useEffect(() => {
        if (pinnedIndex >= 0) list.current?.firstElementChild?.children[pinnedIndex]?.scrollIntoView({ block: 'center' })
    }, [pinnedIndex])

    return (
        <PanelSection
            label={t('perCoworker.title')}
            description={t('perCoworker.detail')}
            aside={
                <TooltipDisabledReason reason={nothingToAdd ? t('perCoworker.allListed') : undefined}>
                    <Button type="button" variant="ghost" size="sm" disabled={nothingToAdd} aria-expanded={adding} onClick={() => setAdding(a => !a)}>
                        <Plus />
                        {t('perCoworker.add')}
                    </Button>
                </TooltipDisabledReason>
            }
        >
            {adding &&
                !nothingToAdd &&
                renderPicker({
                    exclude,
                    onPick: agentId => {
                        onChange(agentId, { ...ruleOf(agentId), mode: 'everything' })
                        setAdding(false)
                    },
                })}
            {listed.length === 0 ? (
                <PanelRow description={t('perCoworker.empty')} />
            ) : (
                <div ref={list}>
                    <PanelList>
                        {listed.map(c => {
                            const rule = ruleOf(c.id)
                            return (
                                <PanelRow
                                    key={c.id}
                                    leading={<CoworkerAvatar id={c.id} />}
                                    title={c.name}
                                    description={
                                        rule.follow && (
                                            <span className="flex items-center gap-1">
                                                <CalendarClock className="size-3 shrink-0" />
                                                {t('perCoworker.following')}
                                            </span>
                                        )
                                    }
                                    actions={
                                        <>
                                            <Select value={rule.mode} onValueChange={mode => onChange(c.id, { ...rule, mode: mode as CoworkerMode })}>
                                                <SelectTrigger size="sm" className="w-32" aria-label={t('notificationsFor', { name: c.name })}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {COWORKER_MODES.map(mode => (
                                                        <SelectItem key={mode} value={mode}>
                                                            {t(`modes.${mode}.label`)}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            <TooltipDisabledReason reason={hasOwnRule(rule) ? undefined : t('perCoworker.alreadyDefault', { name: c.name })}>
                                                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('perCoworker.reset', { name: c.name })} disabled={!hasOwnRule(rule)} onClick={() => onChange(c.id, resetRule(rule))} className="text-muted-foreground">
                                                    <XIcon />
                                                </Button>
                                            </TooltipDisabledReason>
                                        </>
                                    }
                                />
                            )
                        })}
                    </PanelList>
                </div>
            )}
        </PanelSection>
    )
}
