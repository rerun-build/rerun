'use client'

import { NOTIFICATION_SCOPES, type NotificationScope } from '@/lib/notifications/prefs'
import { PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { KeyboardEvent } from 'react'

import { SCOPE_META } from './scope-meta'

const RECOMMENDED: NotificationScope = 'mine'

export function ScopeRadioList({ scope, onChange }: { scope: NotificationScope; onChange: (scope: NotificationScope) => void }) {
    const t = useTranslations('notifications.settings')
    const moveWithArrows = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0
        if (!step) return
        event.preventDefault()
        const next = NOTIFICATION_SCOPES[(NOTIFICATION_SCOPES.indexOf(scope) + step + NOTIFICATION_SCOPES.length) % NOTIFICATION_SCOPES.length]
        onChange(next)
        event.currentTarget.querySelector<HTMLButtonElement>(`[data-scope="${next}"]`)?.focus()
    }

    return (
        <PanelSection label={t('scopeTitle')}>
            <div role="radiogroup" aria-label={t('scopeTitle')} onKeyDown={moveWithArrows}>
                <PanelList>
                    {NOTIFICATION_SCOPES.map(option => {
                        const selected = scope === option
                        const { icon: ScopeIcon } = SCOPE_META[option]
                        return (
                            <button
                                key={option}
                                type="button"
                                role="radio"
                                data-scope={option}
                                aria-checked={selected}
                                tabIndex={selected ? 0 : -1}
                                onClick={() => onChange(option)}
                                className="group/row flex w-full items-start gap-3 bg-linear-to-r from-transparent to-transparent ps-4 text-start transition-colors duration-(--motion-fast) ease-standard outline-none hover:from-accent/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                            >
                                <span className={cn('mt-3.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-(--motion-fast) ease-standard', selected ? 'border-primary' : 'border-muted-foreground/40')}>{selected && <span className="size-2 rounded-full bg-primary" />}</span>
                                <span className={cn('flex min-w-0 flex-1 flex-col gap-0.5 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                        <ScopeIcon className="size-4 text-muted-foreground" />
                                        {t(`scopes.${option}.label`)}
                                        {option === RECOMMENDED && (
                                            <Badge size="xs" tone="brand">
                                                {t('recommended')}
                                            </Badge>
                                        )}
                                    </span>
                                    <span className="text-xs text-muted-foreground">{t(`scopes.${option}.detail`)}</span>
                                </span>
                            </button>
                        )
                    })}
                </PanelList>
            </div>
        </PanelSection>
    )
}
