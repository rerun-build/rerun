'use client'

import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, arrayMove, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Command as CommandPrimitive } from 'cmdk'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from './command'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { cn } from '../cn'
import { CheckboxMark } from './checkbox'
import { useFieldList, useFieldSurface } from './field-surface'
import { CHIP_LAYER } from '../primitives/chip-layer'
import { ChevronsUpDownIcon, GripVerticalIcon, SearchIcon, XIcon } from '../icons'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useKitTranslations } from '../locale'

// A `disabled` option stays listed and cannot be picked; `hint` says why, on its right.
export type ComboboxOption = { value: string; label: string; keywords?: string[]; leading?: ReactNode; disabled?: boolean; hint?: string }

export type ComboboxGroup = { id: string; heading?: string; options: ComboboxOption[] }

type BaseProps = {
    groups: ComboboxGroup[]
    placeholder?: string
    searchPlaceholder?: string
    emptyText?: string
    disabled?: boolean
    className?: string
}

type SingleProps = BaseProps & {
    multiple?: false
    value: string | undefined
    onChange: (value: string) => void
}

type MultiProps = BaseProps & {
    multiple: true
    value: string[]
    onChange: (values: string[]) => void
}

export function Combobox(props: SingleProps | MultiProps) {
    const t = useKitTranslations()
    const {
        groups,
        placeholder = props.multiple ? t('forms.combobox.placeholderMultiple') : t('forms.combobox.placeholder'),
        searchPlaceholder = t('forms.combobox.search'),
        emptyText = t('forms.combobox.empty'),
        disabled,
        className,
    } = props
    const surface = useFieldSurface('trigger')
    const list = useFieldList()
    const [open, setOpen] = useState(false)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null)

    const onOpenChange = (next: boolean) => {
        if (next) setPortalContainer(triggerRef.current?.closest<HTMLElement>('[data-slot="dialog-content"]') ?? null)
        setOpen(next)
    }

    const selectedValues = props.multiple ? props.value : props.value ? [props.value] : []

    const visibleGroups = useMemo(() => {
        if (!props.multiple) return groups
        return groups
            .map(group => ({ ...group, options: group.options.filter(o => !selectedValues.includes(o.value)) }))
            .filter(group => group.options.length > 0)
    }, [groups, props.multiple, selectedValues.join(',')])

    const byValue = useMemo(() => {
        const map = new Map<string, ComboboxOption>()
        for (const group of groups) for (const option of group.options) map.set(option.value, option)
        return map
    }, [groups])

    const selected = useMemo(
        () => selectedValues.map(v => byValue.get(v)).filter((o): o is ComboboxOption => !!o),
        [selectedValues.join(','), byValue],
    )

    const onSelectOption = (value: string) => {
        if (props.multiple) {
            props.onChange(props.value.includes(value) ? props.value.filter(v => v !== value) : [...props.value, value])
        } else {
            props.onChange(value)
            setOpen(false)
        }
    }

    const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

    const onDragEnd = (e: DragEndEvent) => {
        if (!props.multiple) return
        const { active, over } = e
        if (!over || active.id === over.id) return
        const from = props.value.indexOf(String(active.id))
        const to = props.value.indexOf(String(over.id))
        if (from === -1 || to === -1) return
        props.onChange(arrayMove(props.value, from, to))
    }

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                <button
                    ref={triggerRef}
                    type="button"
                    disabled={disabled}
                    className={cn(
                        'flex min-h-9 w-full items-center justify-between gap-2 py-1 pe-2.5 ps-3 text-sm',
                        surface,
                        className,
                    )}
                >
                    {selected.length === 0 ? (
                        <span className="text-muted-foreground">{placeholder}</span>
                    ) : props.multiple ? (
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                            {selected.map(option => (
                                <span
                                    key={option.value}
                                    className="flex max-w-full items-center gap-1 rounded-md bg-foreground/8 py-0.5 pe-1.5 ps-2 text-xs font-medium"
                                >
                                    <span className="truncate">{option.label}</span>
                                    <span
                                        role="button"
                                        aria-label={t('forms.combobox.remove', { option: option.label })}
                                        onPointerDown={e => e.stopPropagation()}
                                        onClick={e => {
                                            e.stopPropagation()
                                            onSelectOption(option.value)
                                        }}
                                        className="rounded-xs text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        <XIcon className="size-3" />
                                    </span>
                                </span>
                            ))}
                        </span>
                    ) : (
                        <span className="flex min-w-0 items-center gap-2">
                            {selected[0].leading}
                            <span className="truncate">{selected[0].label}</span>
                        </span>
                    )}
                    <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" />
                </button>
            </PopoverTrigger>
            <PopoverContent container={portalContainer} align="start" sideOffset={list.sideOffset} className={cn('w-(--radix-popover-trigger-width) gap-0 overflow-hidden', list.content)}>
                <Command className="rounded-none! bg-transparent p-0">
                    <div className={list.search}>
                        <SearchIcon className="size-4 shrink-0" />
                        <CommandPrimitive.Input placeholder={searchPlaceholder} className="h-full w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" />
                    </div>
                    <CommandList>
                        <CommandEmpty>{emptyText}</CommandEmpty>
                        {props.multiple && selected.length > 0 && (
                            <CommandGroup heading={t('forms.combobox.selected')} className="border-b border-foreground/6 p-0 pb-1 **:[[cmdk-group-heading]]:px-2.5">
                                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                                    <SortableContext items={props.value} strategy={verticalListSortingStrategy}>
                                        {selected.map((option, index) => (
                                            <SortableSelectedItem
                                                key={option.value}
                                                option={option}
                                                order={index + 1}
                                                onSelect={() => onSelectOption(option.value)}
                                            />
                                        ))}
                                    </SortableContext>
                                </DndContext>
                            </CommandGroup>
                        )}
                        {visibleGroups.map(group => (
                            <CommandGroup key={group.id} heading={group.heading} className="p-0 pt-1 **:[[cmdk-group-heading]]:px-2.5">
                                {group.options.map(option => (
                                    <CommandItem
                                        key={option.value}
                                        value={option.value}
                                        keywords={option.keywords ?? [option.label]}
                                        onSelect={() => onSelectOption(option.value)}
                                        disabled={option.disabled}
                                        data-checked={!props.multiple && selectedValues.includes(option.value) ? 'true' : undefined}
                                        className={cn(list.item, props.multiple && '[&>svg:last-child]:hidden')}
                                    >
                                        {props.multiple && <SelectionBox />}
                                        {option.leading}
                                        <span className="flex-1 truncate">{option.label}</span>
                                        {option.hint && <span className="shrink-0 text-xs text-muted-foreground">{option.hint}</span>}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        ))}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}

function SortableSelectedItem({ option, order, onSelect }: { option: ComboboxOption; order: number; onSelect: () => void }) {
    const t = useKitTranslations()
    const list = useFieldList()
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: option.value })
    const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }
    return (
        <div ref={setNodeRef} style={style} className={cn(isDragging && 'relative z-10')}>
            <CommandItem
                value={option.value}
                keywords={option.keywords ?? [option.label]}
                onSelect={onSelect}
                className={cn(list.item, '[&>svg:last-child]:hidden')}
            >
                <SelectionBox order={order} />
                {option.leading}
                <span className="flex-1 truncate">{option.label}</span>
                <button
                    type="button"
                    aria-label={t('forms.combobox.reorder', { option: option.label })}
                    onClick={e => e.stopPropagation()}
                    className="cursor-grab touch-none text-muted-foreground transition-colors hover:text-foreground"
                    {...attributes}
                    {...listeners}
                >
                    <GripVerticalIcon className="size-3.5" />
                </button>
            </CommandItem>
        </div>
    )
}

// The box of a multiple choice wears the Checkbox's chips: the neutral one while unpicked, the
// green one with its rank once picked, since the picked options keep an order.
function SelectionBox({ order }: { order?: number }) {
    if (order == null) return <CheckboxMark size="sm" checked={false} />
    return (
        <span className="badge-beam badge-beam--green relative flex size-4 shrink-0 items-center justify-center rounded-[5px] text-[10px] font-semibold text-(--badge-fg) tabular-nums">
            <span aria-hidden className={CHIP_LAYER}>
                <span className="border-beam badge-fade-ring" />
            </span>
            <span className="relative">{order}</span>
        </span>
    )
}
