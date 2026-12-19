'use client'

import * as React from 'react'
import { Popover as PopoverPrimitive } from 'radix-ui'

import { cn } from '../cn'
import { ChevronDown, SearchIcon, XIcon } from '../icons'
import { Field } from './field'
import { CheckboxMark } from './checkbox'
import { useFieldList, useFieldSurface } from './field-surface'
import { useKitTranslations } from '../locale'

interface MultiSelectProps {
    options: readonly string[]
    // What the reader sees for a value, when the stored values are not the words to show.
    optionLabel?: (option: string) => string
    value: string[]
    onChange: (value: string[]) => void
    label?: string
    optional?: boolean
    helperText?: string
    placeholder?: string
    disabled?: boolean
}

export function MultiSelect({ options, optionLabel = option => option, value, onChange, label, optional, helperText, placeholder, disabled }: MultiSelectProps) {
    const t = useKitTranslations()
    const surface = useFieldSurface('trigger')
    const list = useFieldList()
    const [open, setOpen] = React.useState(false)
    const [query, setQuery] = React.useState('')

    const toggle = (option: string) => {
        onChange(value.includes(option) ? value.filter(item => item !== option) : [...value, option])
    }

    const remove = (option: string) => {
        onChange(value.filter(item => item !== option))
    }

    const filtered = options.filter(option => optionLabel(option).toLowerCase().includes(query.trim().toLowerCase()))

    return (
        <Field label={label} optional={optional} helperText={helperText}>
            <PopoverPrimitive.Root
                modal
                open={open}
                onOpenChange={next => {
                    setOpen(next)
                    if (!next) setQuery('')
                }}
            >
                <PopoverPrimitive.Trigger asChild>
                    <button
                        type="button"
                        disabled={disabled}
                        className={cn(
                            'flex min-h-9 w-full flex-wrap items-center gap-1.5 py-1 pe-2.5 ps-2 text-start',
                            surface,
                        )}
                    >
                        {value.length === 0 ? (
                            <span className="px-1 text-sm text-muted-foreground">{placeholder ?? t('forms.select')}</span>
                        ) : (
                            value.map(item => (
                                <span key={item} className="inline-flex items-center gap-1 rounded-md bg-foreground/8 px-2 py-0.5 text-xs font-medium text-foreground">
                                    {optionLabel(item)}
                                    <span
                                        role="button"
                                        tabIndex={-1}
                                        aria-label={t('forms.remove', { item: optionLabel(item) })}
                                        onClick={event => {
                                            event.stopPropagation()
                                            remove(item)
                                        }}
                                        className="text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        <XIcon className="size-3" />
                                    </span>
                                </span>
                            ))
                        )}
                        <ChevronDown className={cn('ms-auto size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
                    </button>
                </PopoverPrimitive.Trigger>

                <PopoverPrimitive.Portal>
                    <PopoverPrimitive.Content
                        align="start"
                        sideOffset={list.sideOffset}
                        className={cn('z-50 w-[var(--radix-popover-trigger-width)] overflow-hidden', list.content)}
                    >
                        <div className={list.search}>
                            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
                            <input
                                autoFocus
                                value={query}
                                onChange={event => setQuery(event.target.value)}
                                placeholder={t('forms.search')}
                                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                            />
                        </div>

                        <div className="max-h-56 overflow-y-auto">
                            {filtered.length === 0 ? (
                                <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t('forms.noResults')}</p>
                            ) : (
                                filtered.map(option => {
                                    const selected = value.includes(option)
                                    return (
                                        <button key={option} type="button" aria-pressed={selected} data-checked={selected} onClick={() => toggle(option)} className={cn(list.item, list.itemHover)}>
                                            <CheckboxMark size="sm" checked={selected} />
                                            <span className="min-w-0 flex-1 truncate">{optionLabel(option)}</span>
                                        </button>
                                    )
                                })
                            )}
                        </div>
                    </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>
        </Field>
    )
}
