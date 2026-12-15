'use client'

import { useBoxLabel } from '@/components/brain/BrainItemProperties'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { PICKER_ITEM, PickerSearchRow, useDialogPortal } from '@/components/ui/command-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { BrainBox, BrainCoworker } from '@/lib/brain/items'
import { membersOf, toggleBox, toggleCoworker, toggleEveryone, type SkillAudience } from '@/lib/brain/skill-audience'
import { BoxIcon, ChevronDownIcon, GlobeIcon, PencilIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode, type Ref } from 'react'

// The Boxes and coworkers the person can see, to pick an audience from.
export type AudienceDirectory = { boxes: BrainBox[]; coworkers: BrainCoworker[] }

export function useAudienceSummary(directory: AudienceDirectory) {
    const t = useTranslations('brain.skills.audience')
    const boxLabel = useBoxLabel()
    return (audience: SkillAudience): string => {
        if (!audience) return t('wholeWorkspace')
        const boxes = directory.boxes.filter(box => audience.boxes.includes(box.id))
        const coworkers = directory.coworkers.filter(coworker => audience.coworkers.includes(coworker.id))
        if (boxes.length === 0 && coworkers.length === 0) return t('nobody')
        return t('summary', {
            boxCount: boxes.length,
            boxName: boxes[0] ? boxLabel(boxes[0]) : '',
            coworkerCount: coworkers.length,
            coworkerName: coworkers[0]?.name ?? '',
            both: boxes.length > 0 && coworkers.length > 0 ? 'yes' : 'no',
        })
    }
}

// `coworkersOnly` picks coworkers one by one, for the editors of a skill: no whole workspace, no Box.
type ListProps = { audience: SkillAudience; onChange: (audience: SkillAudience) => void; directory: AudienceDirectory; locked?: string; coworkersOnly?: boolean }

function AudienceList({ audience, onChange, directory, locked, coworkersOnly = false }: ListProps) {
    const t = useTranslations('brain.skills.audience')
    const boxLabel = useBoxLabel()
    const boxOf = (spaceId: string) => directory.boxes.find(box => box.id === spaceId) ?? null
    return (
        <Command>
            <PickerSearchRow placeholder={coworkersOnly ? t('searchCoworker') : t('search')} />
            <CommandList className="max-h-80 border-t border-border/50 pt-1">
                <CommandEmpty>{t('empty')}</CommandEmpty>
                {!coworkersOnly && (
                    <CommandItem value={t('wholeWorkspace')} onSelect={() => onChange(toggleEveryone(audience, locked))} className={PICKER_ITEM}>
                        <Checkbox size="sm" checked={audience === null} className="pointer-events-none" />
                        <GlobeIcon className="size-4 text-muted-foreground" />
                        <span className="flex-1 truncate">{t('wholeWorkspace')}</span>
                        <span className="text-xs text-muted-foreground">{directory.coworkers.length}</span>
                    </CommandItem>
                )}
                {!coworkersOnly && directory.boxes.length > 0 && (
                    <>
                        <CommandSeparator className="my-1" />
                        <CommandGroup heading={t('boxes')}>
                            {directory.boxes.map(box => (
                                <CommandItem key={box.id} value={`box ${boxLabel(box)} ${box.id}`} disabled={audience === null} onSelect={() => onChange(toggleBox(audience, box.id, directory.coworkers, locked))} className={PICKER_ITEM}>
                                    <Checkbox size="sm" checked={audience === null || audience.boxes.includes(box.id)} className="pointer-events-none" />
                                    <BoxIcon className="size-4 text-muted-foreground" />
                                    <span className="flex-1 truncate">{boxLabel(box)}</span>
                                    <span className="text-xs text-muted-foreground">{directory.coworkers.filter(coworker => coworker.spaceId === box.id).length}</span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </>
                )}
                {!coworkersOnly && <CommandSeparator className="my-1" />}
                <CommandGroup heading={t('coworkers')}>
                    {directory.coworkers.map(coworker => {
                        const box = boxOf(coworker.spaceId)
                        const viaBox = audience !== null && audience.boxes.includes(coworker.spaceId)
                        const isLocked = coworker.id === locked
                        const covered = audience === null || viaBox
                        return (
                            <CommandItem
                                key={coworker.id}
                                value={`coworker ${coworker.name} ${coworker.id}`}
                                disabled={covered || isLocked}
                                onSelect={() => onChange(toggleCoworker(audience, coworker.id))}
                                className={PICKER_ITEM}
                            >
                                <Checkbox size="sm" checked={covered || isLocked || (audience?.coworkers.includes(coworker.id) ?? false)} className="pointer-events-none" />
                                <AgentBuddy agentId={coworker.id} size={20} animated={false} facing="right" />
                                <span className="flex-1 truncate">{coworker.name}</span>
                                <span className="truncate text-xs text-muted-foreground">{isLocked ? t('itsSkill') : viaBox && box ? t('viaBox', { box: boxLabel(box) }) : box ? boxLabel(box) : ''}</span>
                            </CommandItem>
                        )
                    })}
                </CommandGroup>
            </CommandList>
        </Command>
    )
}

type PopoverProps = ListProps & {
    trigger: (open: boolean, ref: Ref<HTMLButtonElement>) => ReactNode
    className?: string
}

function AudiencePopover({ audience, onChange, directory, locked, coworkersOnly, trigger, className }: PopoverProps) {
    const [open, setOpen] = useState(false)
    const { triggerRef, container, capture } = useDialogPortal()
    const onOpenChange = (next: boolean) => {
        if (next) capture()
        setOpen(next)
    }
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>{trigger(open, triggerRef)}</PopoverTrigger>
            <PopoverContent container={container} align="start" className={cn('w-[min(20rem,calc(100vw-2rem))] p-0 pt-2', className)}>
                <AudienceList audience={audience} onChange={onChange} directory={directory} locked={locked} coworkersOnly={coworkersOnly} />
            </PopoverContent>
        </Popover>
    )
}

function RemoveX({ label, onRemove }: { label: string; onRemove: () => void }) {
    return (
        <button type="button" aria-label={label} onClick={onRemove} className="-me-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground">
            <XIcon className="size-2.5" />
        </button>
    )
}

export function WholeWorkspaceBadge() {
    const t = useTranslations('brain.skills.audience')
    return (
        <Badge size="xs" tone="brand" glow={false} leading={<GlobeIcon className="size-2.5" />}>
            {t('wholeWorkspace')}
        </Badge>
    )
}

type UsedByProps = {
    audience: SkillAudience
    directory: AudienceDirectory
    editable: boolean
    onChange: (audience: SkillAudience) => void
    coworkersOnly?: boolean
    emptyLabel?: string
    disabledReason?: string
}

// The "Used by" of a skill of the Brain: its audience as badges, each with a cross, and the picker.
// On an engine from before the audience it reads as the whole workspace, with nothing to change. With
// `coworkersOnly` it is the "Can edit" line, and `disabledReason` shows the picker to whoever may not use it.
export function SkillUsedBy({ audience, directory, editable, onChange, coworkersOnly, emptyLabel, disabledReason }: UsedByProps) {
    const t = useTranslations('brain.skills.audience')
    const boxLabel = useBoxLabel()
    const boxes = audience ? directory.boxes.filter(box => audience.boxes.includes(box.id)) : []
    const coworkers = audience ? directory.coworkers.filter(coworker => audience.coworkers.includes(coworker.id)) : []
    return (
        <>
            {audience === null ? (
                <WholeWorkspaceBadge />
            ) : (
                <>
                    {boxes.map(box => (
                        <Badge
                            key={box.id}
                            size="xs"
                            tone="neutral"
                            glow={false}
                            leading={<BoxIcon className="size-2.5" />}
                            trailing={editable && <RemoveX label={t('remove', { name: boxLabel(box) })} onRemove={() => onChange(toggleBox(audience, box.id, directory.coworkers))} />}
                        >
                            {boxLabel(box)}
                        </Badge>
                    ))}
                    {coworkers.map(coworker => (
                        <Badge
                            key={coworker.id}
                            size="xs"
                            tone="neutral"
                            glow={false}
                            leading={<AgentBuddy agentId={coworker.id} size={12} animated={false} facing="right" />}
                            trailing={editable && <RemoveX label={t('remove', { name: coworker.name })} onRemove={() => onChange(toggleCoworker(audience, coworker.id))} />}
                        >
                            {coworker.name}
                        </Badge>
                    ))}
                    {boxes.length === 0 && coworkers.length === 0 && <span className="text-sm text-muted-foreground">{emptyLabel ?? t('nobody')}</span>}
                </>
            )}
            {editable && (
                <AudiencePopover
                    audience={audience}
                    onChange={onChange}
                    directory={directory}
                    coworkersOnly={coworkersOnly}
                    trigger={(_, ref) => (
                        <Button ref={ref} size="xs" variant="ghost" className="text-muted-foreground">
                            <PencilIcon /> {t('edit')}
                        </Button>
                    )}
                />
            )}
            {!editable && disabledReason && (
                <TooltipDisabledReason reason={disabledReason}>
                    <Button size="xs" variant="ghost" className="text-muted-foreground" disabled>
                        <PencilIcon /> {t('edit')}
                    </Button>
                </TooltipDisabledReason>
            )}
        </>
    )
}

// The field of the share dialog: the trigger of CoworkerSelect, buddies then who, over the same picker.
export function SkillAudienceField({ audience, onChange, directory, locked, disabled }: { audience: SkillAudience; onChange: (audience: SkillAudience) => void; directory: AudienceDirectory; locked: string; disabled?: boolean }) {
    const summary = useAudienceSummary(directory)
    const users = membersOf(audience, directory.coworkers)
    const field = (open: boolean, ref?: Ref<HTMLButtonElement>) => (
        <button
            ref={ref}
            type="button"
            disabled={disabled}
            className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-transparent ps-3 pe-2 text-start text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
        >
            {audience === null ? (
                <GlobeIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
                <span className="flex shrink-0 items-center">
                    {users.slice(0, 3).map((user, index) => (
                        <AgentBuddy key={user.id} agentId={user.id} size={18} animated={false} facing="right" className={cn(index > 0 && '-ms-2')} />
                    ))}
                </span>
            )}
            <span className="min-w-0 flex-1 truncate">{summary(audience)}</span>
            <ChevronDownIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
        </button>
    )
    if (disabled) return field(false)
    return <AudiencePopover audience={audience} onChange={onChange} directory={directory} locked={locked} className="w-(--radix-popover-trigger-width)" trigger={field} />
}
