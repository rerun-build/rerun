'use client'

import { THEME_CSS_MAX_LENGTH, themeColorHex, type ThemeMode, type ThemeVariable, type ThemeWarning } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ColorWheel } from '@/components/ui/color-picker'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { AlertTriangleIcon, MoonIcon, RotateCwIcon, SunIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { ThemeDraftState } from './useThemeDraft'

export const MODE_ICON: Record<ThemeMode, ReactNode> = { light: <SunIcon />, dark: <MoonIcon /> }

// A swatch that shows a translucent color over a checkerboard, so an alpha reads as one.
export function Swatch({ value, className }: { value: string | undefined; className?: string }) {
    return (
        <span aria-hidden className={cn('relative block size-5 shrink-0 overflow-hidden rounded-md ring-1 ring-border ring-inset', className)} style={{ backgroundImage: 'repeating-conic-gradient(var(--muted) 0 25%, transparent 0 50%)', backgroundSize: '8px 8px' }}>
            <span className="absolute inset-0" style={{ background: value }} />
        </span>
    )
}

export function useVariableLabel() {
    const t = useTranslations('organization.theme.variables')
    return (name: string) => t(name as Parameters<typeof t>[0])
}

function warningsOf(warnings: ThemeWarning[], name: string) {
    return warnings.filter(warning => warning.variable === name)
}

function useWarningText() {
    const t = useTranslations('organization.theme.warnings')
    const label = useVariableLabel()
    return (warning: ThemeWarning) => (warning.kind === 'contrast' ? t('contrast', { name: label(warning.variable), on: label(warning.on), ratio: warning.ratio.toFixed(1), least: warning.least }) : t('status', { name: label(warning.variable), status: label(warning.status) }))
}

// One value of one side: its swatch and text, a popover to change it, a dot when it differs from the default.
export function ValueCell({ state, mode, variable, compact = false }: { state: ThemeDraftState; mode: ThemeMode; variable: ThemeVariable; compact?: boolean }) {
    const t = useTranslations('organization.theme')
    const label = useVariableLabel()
    const warningText = useWarningText()
    const value = state.resolved[mode][variable.name] ?? ''
    const changed = state.changed(mode, variable.name)
    const warnings = warningsOf(state.warnings[mode], variable.name)

    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" onClick={state.held.guard(() => {})} aria-label={t('edit', { name: `${label(variable.name)} (${t(mode)})` })} className={cn('group/value flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-1.5 text-start text-xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', compact && 'h-8 w-auto px-1')}>
                    {variable.kind === 'color' && <Swatch value={value} />}
                    {!compact && <span className={cn('min-w-0 flex-1 truncate font-mono', changed ? 'text-foreground' : 'text-muted-foreground')}>{value || '—'}</span>}
                    {changed && <span aria-label={t('changed')} className="size-1.5 shrink-0 rounded-full bg-brand" />}
                    {state.isInvalid(mode, variable.name) && <AlertTriangleIcon aria-label={t('valueInvalid')} className="size-3.5 shrink-0 text-destructive" />}
                    {warnings.length > 0 && <AlertTriangleIcon aria-label={warnings.map(warningText).join('. ')} className="size-3.5 shrink-0 text-warning" />}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" collisionPadding={12} className="w-72 space-y-3">
                <ValueEditor state={state} mode={mode} variable={variable} />
            </PopoverContent>
        </Popover>
    )
}

// What changes one value of one side: a picker for a color, the raw value, its warnings, a way back.
function ValueEditor({ state, mode, variable, showTitle = true }: { state: ThemeDraftState; mode: ThemeMode; variable: ThemeVariable; showTitle?: boolean }) {
    const t = useTranslations('organization.theme')
    const label = useVariableLabel()
    const warningText = useWarningText()
    const value = state.resolved[mode][variable.name] ?? ''
    const changed = state.changed(mode, variable.name)
    const warnings = warningsOf(state.warnings[mode], variable.name)
    const invalid = state.isInvalid(mode, variable.name)
    const hex = variable.kind === 'color' ? themeColorHex(value) : null
    return (
        <div className="space-y-3">
            {showTitle && (
                <div className="flex items-center gap-2 text-sm font-medium [&_svg]:size-4 [&_svg]:text-muted-foreground">
                    {MODE_ICON[mode]}
                    <span className="min-w-0 flex-1 truncate">{label(variable.name)}</span>
                    <span className="font-mono text-xs font-normal text-muted-foreground">--{variable.name}</span>
                </div>
            )}
            {hex && <ColorWheel value={hex} onChange={next => state.setValue(mode, variable.name, next)} />}
            <Field label={t('value')} htmlFor={`theme-${mode}-${variable.name}`} helperText={variable.kind === 'color' ? t('valueHint') : undefined} error={invalid ? t('valueInvalid') : undefined}>
                {variable.kind === 'shadow' ? (
                    <Textarea id={`theme-${mode}-${variable.name}`} value={value} rows={4} spellCheck={false} aria-invalid={invalid || undefined} onChange={event => state.setValue(mode, variable.name, event.target.value)} className="font-mono text-xs" />
                ) : (
                    <Input id={`theme-${mode}-${variable.name}`} value={value} spellCheck={false} autoComplete="off" aria-invalid={invalid || undefined} onChange={event => state.setValue(mode, variable.name, event.target.value)} className="font-mono text-xs" />
                )}
            </Field>
            {warnings.map(warning => (
                <p key={warning.kind} className="flex gap-1.5 text-xs text-warning">
                    <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
                    {warningText(warning)}
                </p>
            ))}
            {changed && (
                <Button type="button" variant="ghost" size="sm" onClick={() => state.setValue(mode, variable.name, null)}>
                    <RotateCwIcon />
                    {t('reset')}
                </Button>
            )}
        </div>
    )
}

// Every warning of both sides, as advice: saving still works.
export function WarningsSummary({ state, className }: { state: ThemeDraftState; className?: string }) {
    const t = useTranslations('organization.theme')
    const warningText = useWarningText()
    const all = (['light', 'dark'] as const).flatMap(mode => state.warnings[mode].map(warning => ({ mode, warning })))
    if (all.length === 0) return null
    return (
        <Alert variant="warning" className={className}>
            <AlertTriangleIcon />
            <AlertTitle>{t('warnings.title', { count: all.length })}</AlertTitle>
            <AlertDescription>
                <ul className="space-y-0.5">
                    {all.map(({ mode, warning }) => (
                        <li key={`${mode}-${warning.variable}-${warning.kind}`}>
                            {t(mode)} · {warningText(warning)}
                        </li>
                    ))}
                </ul>
                <p className="mt-1 text-muted-foreground">{t('warnings.hint')}</p>
            </AlertDescription>
        </Alert>
    )
}

// CSS, the same in every language.
const CSS_PLACEHOLDER = '.sidebar {\n  letter-spacing: 0.01em;\n}'

export function CssPanel({ state }: { state: ThemeDraftState }) {
    const t = useTranslations('organization.theme.css')
    return (
        <div className="space-y-3">
            <Alert variant="warning">
                <AlertTriangleIcon />
                <AlertDescription>{t('risk')}</AlertDescription>
            </Alert>
            <Field label={t('title')} htmlFor="theme-css" helperText={t('hint', { max: THEME_CSS_MAX_LENGTH })}>
                <Textarea id="theme-css" value={state.draft.css} placeholder={CSS_PLACEHOLDER} spellCheck={false} rows={12} onChange={event => state.setCss(event.target.value)} className="font-mono text-xs" {...state.held.field} />
            </Field>
        </div>
    )
}
