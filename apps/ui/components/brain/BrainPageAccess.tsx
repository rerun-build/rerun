'use client'

import { useBoxLabel } from '@/components/brain/BrainItemProperties'
import { PageProperty } from '@/components/brain/BrainPageParts'
import type { AudienceDirectory } from '@/components/brain/SkillAudiencePicker'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { PICKER_ITEM, PickerSearchRow, useDialogPortal } from '@/components/ui/command-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { BoxIcon, GlobeIcon, LockIcon, PencilIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { NOBODY_YET, toggleBrainPageReader, type BrainAccessMember, type BrainPageAccess } from '@rerun/contracts'
import { MemberAvatar } from '@rerun/ui/inbox'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { AnimatedList, AnimatedListItem } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode, type Ref } from 'react'

// Who may read a page of the Brain, and the coworkers who may use it in their answers: `null` is the
// whole workspace. A Box brings every coworker of that Box and every member who reaches it; an admin
// reads every page.
type PageAccess = BrainPageAccess
type AccessDirectory = AudienceDirectory & { members: BrainAccessMember[] }

const reachesBox = (member: BrainAccessMember, boxId: string) => member.reaches === 'all' || member.reaches.includes(boxId)

function AccessList({ access, onChange, directory }: { access: PageAccess; onChange: (access: PageAccess) => void; directory: AccessDirectory }) {
    const t = useTranslations('brain.access')
    const boxLabel = useBoxLabel()
    const everyone = access === null
    return (
        <Command>
            <PickerSearchRow placeholder={t('search')} />
            <CommandList className="max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-4rem))] border-t border-border/50 pt-1">
                <CommandEmpty>{t('empty')}</CommandEmpty>
                <CommandItem value={t('everyone')} onSelect={() => onChange(everyone ? NOBODY_YET : null)} className={PICKER_ITEM}>
                    <Checkbox size="sm" checked={everyone} className="pointer-events-none" />
                    <GlobeIcon className="size-4 text-muted-foreground" />
                    <span className="flex-1 truncate">{t('everyone')}</span>
                </CommandItem>
                <CommandSeparator className="my-1" />
                {directory.boxes.length > 0 && (
                    <>
                        <CommandGroup heading={t('boxes')}>
                            {directory.boxes.map(box => (
                                <CommandItem key={box.id} value={`box ${boxLabel(box)} ${box.id}`} disabled={everyone} onSelect={() => onChange(toggleBrainPageReader(access, 'boxes', box.id))} className={PICKER_ITEM}>
                                    <Checkbox size="sm" checked={everyone || (access?.boxes.includes(box.id) ?? false)} className="pointer-events-none" />
                                    <BoxIcon className="size-4 text-muted-foreground" />
                                    <span className="flex-1 truncate">{boxLabel(box)}</span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator className="my-1" />
                    </>
                )}
                <CommandGroup heading={t('members')}>
                    {directory.members.map(member => {
                        const viaBox = access !== null && access.boxes.some(box => reachesBox(member, box))
                        const given = member.readsAll || viaBox
                        return (
                            <CommandItem key={member.id} value={`member ${member.name} ${member.id}`} disabled={everyone || given} onSelect={() => onChange(toggleBrainPageReader(access, 'members', member.id))} className={PICKER_ITEM}>
                                <Checkbox size="sm" checked={everyone || given || (access?.members.includes(member.id) ?? false)} className="pointer-events-none" />
                                <MemberAvatar name={member.name} photo={member.photo} size={20} />
                                <span className="flex-1 truncate">{member.name}</span>
                                {given && <span className="text-xs text-muted-foreground">{member.readsAll ? t('readsAll') : t('viaBox')}</span>}
                            </CommandItem>
                        )
                    })}
                </CommandGroup>
                {directory.coworkers.length > 0 && (
                    <>
                        <CommandSeparator className="my-1" />
                        <CommandGroup heading={t('coworkers')}>
                            {directory.coworkers.map(coworker => {
                                const viaBox = access !== null && access.boxes.includes(coworker.spaceId)
                                return (
                                    <CommandItem key={coworker.id} value={`coworker ${coworker.name} ${coworker.id}`} disabled={everyone || viaBox} onSelect={() => onChange(toggleBrainPageReader(access, 'coworkers', coworker.id))} className={PICKER_ITEM}>
                                        <Checkbox size="sm" checked={everyone || viaBox || (access?.coworkers.includes(coworker.id) ?? false)} className="pointer-events-none" />
                                        <AgentBuddy agentId={coworker.id} size={20} animated={false} facing="right" />
                                        <span className="flex-1 truncate">{coworker.name}</span>
                                        {viaBox && <span className="text-xs text-muted-foreground">{t('viaBox')}</span>}
                                    </CommandItem>
                                )
                            })}
                        </CommandGroup>
                    </>
                )}
            </CommandList>
        </Command>
    )
}

function AccessPopover({ trigger, children, defaultOpen = false }: { trigger: (ref: Ref<HTMLButtonElement>) => ReactNode; children: ReactNode; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen)
    const { triggerRef, container, capture } = useDialogPortal()
    return (
        <Popover
            open={open}
            onOpenChange={next => {
                if (next) capture()
                setOpen(next)
            }}
        >
            <PopoverTrigger asChild>{trigger(triggerRef)}</PopoverTrigger>
            <PopoverContent container={container} side="bottom" align="start" collisionPadding={12} onOpenAutoFocus={event => event.preventDefault()} className="w-[min(20rem,calc(100vw-2rem))] p-0 pt-2">
                {children}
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

function AccessBadges({ access, directory, onChange }: { access: NonNullable<PageAccess>; directory: AccessDirectory; onChange?: (access: PageAccess) => void }) {
    const t = useTranslations('brain.access')
    const boxLabel = useBoxLabel()
    const chosen = [...directory.members.filter(member => access.members.includes(member.id)).map(member => ({ kind: 'members' as const, id: member.id, name: member.name, leading: <MemberAvatar name={member.name} photo={member.photo} size={12} /> })), ...directory.boxes.filter(box => access.boxes.includes(box.id)).map(box => ({ kind: 'boxes' as const, id: box.id, name: boxLabel(box), leading: <BoxIcon className="size-2.5" /> })), ...directory.coworkers.filter(coworker => access.coworkers.includes(coworker.id)).map(coworker => ({ kind: 'coworkers' as const, id: coworker.id, name: coworker.name, leading: <AgentBuddy agentId={coworker.id} size={12} animated={false} facing="right" /> }))]
    if (chosen.length === 0) return <span className="text-sm text-muted-foreground">{t('nobody')}</span>
    return (
        <AnimatedList className="flex flex-wrap items-center gap-1.5">
            {chosen.map(item => (
                <AnimatedListItem key={`${item.kind}:${item.id}`}>
                    <Badge size="xs" tone="neutral" glow={false} leading={item.leading} trailing={onChange && <RemoveX label={t('remove', { name: item.name })} onRemove={() => onChange(toggleBrainPageReader(access, item.kind, item.id))} />}>
                        {item.name}
                    </Badge>
                </AnimatedListItem>
            ))}
        </AnimatedList>
    )
}

function EveryoneBadge() {
    const t = useTranslations('brain.access')
    return (
        <Badge size="xs" tone="neutral" glow={false} leading={<GlobeIcon className="size-2.5" />}>
            {t('everyone')}
        </Badge>
    )
}

// Without `onChange`, the person only sees who reads the page.
type AccessProps = { access: PageAccess; directory: AccessDirectory; onChange?: (access: PageAccess) => void; defaultOpen?: boolean }

// Who reads the page, as one more property under its title, like the Box and the tags.
export function BrainAccessProperty({ access, directory, onChange, defaultOpen }: AccessProps) {
    const t = useTranslations('brain.access')
    return (
        <PageProperty label={t('label')}>
            {access === null ? <EveryoneBadge /> : <AccessBadges access={access} directory={directory} onChange={onChange} />}
            {onChange && (
                <AccessPopover
                    defaultOpen={defaultOpen}
                    trigger={ref => (
                        <Button ref={ref} size="xs" variant="ghost" className="text-muted-foreground">
                            <PencilIcon /> {t('edit')}
                        </Button>
                    )}
                >
                    <AccessList access={access} onChange={onChange} directory={directory} />
                </AccessPopover>
            )}
        </PageProperty>
    )
}

// The mark of a page that is not open to the whole workspace, in the sidebar and the top bar.
export function RestrictedMark({ className }: { className?: string }) {
    const t = useTranslations('brain.access')
    return <LockIcon aria-label={t('restricted')} className={cn('size-3 shrink-0 text-muted-foreground', className)} />
}
