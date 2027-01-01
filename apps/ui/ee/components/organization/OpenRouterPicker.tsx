'use client'

import type { OpenRouterModel } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { ModelLogo } from '@/components/usage/usage-directory'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { GlassStatus } from '@/components/ui/glass-status'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

import { modelDisplayName } from './model-catalog'

type OpenRouterListProps = {
    models: OpenRouterModel[]
    // The OpenRouter ids already in the catalogue: listed with a check, picked again they leave it.
    added: Set<string>
    onPick: (model: OpenRouterModel) => void
    className?: string
    listClassName?: string
}

// OpenRouter's whole list, searchable by name, vendor or id, with what each model costs and holds.
function OpenRouterList({ models, added, onPick, className, listClassName }: OpenRouterListProps) {
    const t = useTranslations('organization.models.catalog')
    return (
        <Command className={cn('bg-transparent', className)}>
            <CommandInput placeholder={t('search', { count: models.length })} />
            <CommandList className={cn('max-h-80', listClassName)}>
                <CommandEmpty>{t('searchEmpty')}</CommandEmpty>
                {models.map(model => (
                    <CommandItem key={model.id} value={`${model.name} ${model.id}`} onSelect={() => onPick(model)} className="gap-3 py-2 [&>svg:last-child]:hidden">
                        <ModelLogo model={model.id} small />
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm">{modelDisplayName(model)}</span>
                            <span className="truncate font-mono text-[11px] text-muted-foreground">{model.id}</span>
                        </span>
                        <ModelFacts model={model} className="max-sm:hidden" />
                        <span className="flex size-4 shrink-0 items-center justify-center">{added.has(model.id) && <GlassStatus animated />}</span>
                    </CommandItem>
                ))}
            </CommandList>
        </Command>
    )
}

// The context window and the price of a model, in one muted line.
export function ModelFacts({ model, className }: { model: Pick<OpenRouterModel, 'contextLength' | 'inputUsdPerMillion' | 'outputUsdPerMillion'>; className?: string }) {
    const t = useTranslations('organization.models.catalog')
    const locale = useLocale()
    const usd = (value: number) => formatNumber(value, locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 })
    return (
        <span className={cn('shrink-0 text-end text-xs text-muted-foreground tabular-nums', className)}>
            {t('facts', { context: formatNumber(model.contextLength, locale, { notation: 'compact' }), input: usd(model.inputUsdPerMillion), output: usd(model.outputUsdPerMillion) })}
        </span>
    )
}

type OpenRouterPickerProps = Omit<OpenRouterListProps, 'className' | 'listClassName'> & { children: ReactNode; align?: 'start' | 'end' }

// The OpenRouter list in a popover, opened by the button it wraps. Modal: over a dialog, its list would not scroll otherwise.
export function OpenRouterPicker({ children, align = 'end', onPick, ...list }: OpenRouterPickerProps) {
    const [open, setOpen] = useState(false)
    return (
        <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent align={align} className="w-[min(34rem,calc(100vw-2rem))] p-1">
                <OpenRouterList
                    {...list}
                    onPick={model => {
                        onPick(model)
                        setOpen(false)
                    }}
                />
            </PopoverContent>
        </Popover>
    )
}
