'use client'

import type { MouseEvent } from 'react'
import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import { PlusIcon, Trash2 } from '../icons'
import { useKitTranslations } from '../locale'
import { Button } from '../primitives/button'
import { Field } from './field'
import { Input } from './input'

// `nameLocked`: a name already stored, kept as it is. `valuePlaceholder`: what the empty value says,
// for a secret on file that is never shown again.
export type Pair = { name: string; value: string; nameLocked?: boolean; valuePlaceholder?: string }

type PairRowsProps = {
    id: string
    pairs: Pair[]
    nameLabel: string
    valueLabel: string
    optional?: boolean
    namePlaceholder?: string
    valuePlaceholder?: string
    // A class for the fields that hold a value, such as the tint of values pasted from a config.
    tint?: string
    faulty?: boolean
    onChange: (pairs: Pair[]) => void
    onBlurRow?: (index: number) => void
    // With these, each line gets a remove button and a link under the lines adds one.
    addLabel?: string
    onAdd?: () => void
    onRemove?: (index: number) => void
    // `sm`: the 32px fields of a dense form, with a name column wide enough for `CF-Access-Client-Secret`.
    size?: 'default' | 'sm'
}

// A click on the bin leaves the focus in the line, so a line removed is not saved by its blur first.
const keepFocusOnTheRow = (event: MouseEvent) => event.preventDefault()

// One line per value, its name next to a value that stays masked. The two columns stack on a narrow screen.
export function PairRows({ id, pairs, nameLabel, valueLabel, optional, namePlaceholder, valuePlaceholder, tint, faulty, onChange, onBlurRow, addLabel, onAdd, onRemove, size = 'default' }: PairRowsProps) {
    const t = useKitTranslations()
    const small = size === 'sm'
    const update = (index: number, patch: Partial<Pair>) => onChange(pairs.map((pair, i) => (i === index ? { ...pair, ...patch } : pair)))
    return (
        <div className="space-y-2">
            <div className="space-y-4 sm:space-y-2">
                {pairs.map((pair, index) => {
                    const first = index === 0
                    return (
                        <div key={index} className={cn('grid gap-x-3 gap-y-2', small ? 'sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]' : 'sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]')}>
                            <Field label={first ? nameLabel : undefined} htmlFor={`${id}-name-${index}`} optional={first && optional}>
                                <Input
                                    id={`${id}-name-${index}`}
                                    aria-label={first ? undefined : nameLabel}
                                    className={cn('font-mono', small && 'h-8 text-xs', pair.value && tint)}
                                    value={pair.name}
                                    title={pair.name}
                                    readOnly={pair.nameLocked}
                                    placeholder={namePlaceholder}
                                    autoComplete="off"
                                    spellCheck={false}
                                    onChange={e => update(index, { name: e.target.value })}
                                    onBlur={() => onBlurRow?.(index)}
                                />
                            </Field>
                            <Field label={first ? valueLabel : undefined} htmlFor={`${id}-value-${index}`} optional={first && optional}>
                                <div className="flex items-center gap-1">
                                    <div className="relative min-w-0 flex-1 rounded-lg">
                                        <Input
                                            id={`${id}-value-${index}`}
                                            aria-label={first ? undefined : valueLabel}
                                            className={cn(small && 'h-8 font-mono text-xs', pair.value && tint)}
                                            type="password"
                                            autoComplete="off"
                                            value={pair.value}
                                            onChange={e => update(index, { value: e.target.value })}
                                            onBlur={() => onBlurRow?.(index)}
                                            placeholder={pair.valuePlaceholder ?? valuePlaceholder}
                                        />
                                        {faulty && (pair.value || pair.valuePlaceholder) && <BorderBeam pattern="arcs" tone="red" width={1} outset={1} />}
                                    </div>
                                    {onRemove && (
                                        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label={t('forms.remove', { item: pair.name || valueLabel })} onMouseDown={keepFocusOnTheRow} onClick={() => onRemove(index)}>
                                            <Trash2 />
                                        </Button>
                                    )}
                                </div>
                            </Field>
                        </div>
                    )
                })}
            </div>
            {onAdd && addLabel && (
                <button type="button" onClick={onAdd} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                    <PlusIcon className="size-3" />
                    {addLabel}
                </button>
            )}
        </div>
    )
}
