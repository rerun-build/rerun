'use client'

import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ChevronDown } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import type { ComponentProps, ReactNode } from 'react'

import type { CoworkerOption } from '@/hooks/useCoworkerOptions'
import { CoworkerStack, EstimateLine, ScopeMenu, useAlertLabels } from './RunAlertParts'
import { ALERT_STEPS, FAILURE_WINDOWS, type FailureWindow, type RunAlert } from '@/lib/notifications/run-alerts'

// `estimate`: how many times the rule would have gone off over the last 7 days, null while it is counted.
type EditorProps = { alert: RunAlert; coworkers: CoworkerOption[]; onChange: (alert: RunAlert) => void; estimate: number | null }

// The page of one rule, under the dialog's header (which carries the way back and the delete): the
// rule is a sentence, each value a token that opens its few choices.
export function RunAlertEditor({ alert, coworkers, onChange, estimate }: EditorProps) {
    const t = useTranslations('notifications.settings.alerts')
    const labels = useAlertLabels(coworkers)

    const countToken = () => (
        <ValueToken label={labels.threshold(alert.kind, alert.threshold)} value={String(alert.threshold)} onChange={value => onChange({ ...alert, threshold: Number(value) })} options={ALERT_STEPS[alert.kind].map(count => ({ value: String(count), label: labels.threshold(alert.kind, count) }))} />
    )
    const windowToken = () => (
        <ValueToken label={labels.window(alert.windowHours)} value={String(alert.windowHours)} onChange={value => onChange({ ...alert, windowHours: Number(value) as FailureWindow })} options={FAILURE_WINDOWS.map(hours => ({ value: String(hours), label: labels.window(hours) }))} />
    )
    const channelToken = () => (
        <ValueToken
            label={labels.channel(alert.email)}
            value={alert.email ? 'email' : 'app'}
            onChange={value => onChange({ ...alert, email: value === 'email' })}
            options={[
                { value: 'app', label: labels.channel(false) },
                { value: 'email', label: labels.channel(true) },
            ]}
        />
    )
    const scopeToken = () => (
        <ScopeMenu agentIds={alert.agentIds} coworkers={coworkers} onChange={agentIds => onChange({ ...alert, agentIds })}>
            <Token leading={<CoworkerStack agentIds={alert.agentIds} />}>{labels.scope(alert.agentIds)}</Token>
        </ScopeMenu>
    )
    const tokens = { count: alert.threshold, countToken, windowToken, scopeToken, channelToken }

    return (
        <div className="flex flex-col gap-5 pt-1">
            <p className="text-lg leading-[2.3] font-medium text-balance text-muted-foreground">{t.rich(`sentence.${alert.kind}`, tokens)}</p>
            <EstimateLine count={estimate} className="text-sm" />
        </div>
    )
}

// A span rather than a button: a button is laid out as a block inside the line, so the comma after
// it could wrap to the next line on its own. `nowrap` keeps a value whole when the line breaks.
function Token({ leading, children, className, ...props }: ComponentProps<'span'> & { leading?: ReactNode }) {
    return (
        <span role="button" tabIndex={0} {...props} className={cn('cursor-pointer rounded-md border bg-background px-2 py-0.5 whitespace-nowrap text-foreground shadow-xs transition-colors outline-none hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50', className)}>
            {leading && <span className="me-1.5 inline-flex align-[-2px]">{leading}</span>}
            <span className="inline-block max-w-[min(18rem,calc(100vw-8rem))] truncate align-bottom">{children}</span>
            <ChevronDown className="ms-1 inline size-3.5 align-[-1px] opacity-50" />
        </span>
    )
}

function ValueToken({ label, value, options, onChange }: { label: ReactNode; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Token>{label}</Token>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
                    {options.map(option => (
                        <DropdownMenuRadioItem key={option.value} value={option.value}>
                            {option.label}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
