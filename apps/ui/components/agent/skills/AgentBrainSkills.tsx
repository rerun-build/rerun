'use client'

import { useBoxLabel } from '@/components/brain/BrainItemProperties'
import { useAudienceSummary, type AudienceDirectory } from '@/components/brain/SkillAudiencePicker'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { PICKER_ITEM, PickerSearchRow } from '@/components/ui/command-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { reasonOf, type AudienceMember, type SkillAudience } from '@/lib/brain/skill-audience'
import { BrainIcon, LayersIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { BrainSkill } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

// "From the Brain": the skills of the Brain this coworker does not use yet. Picking one names it in the
// skill's audience.
export function AddFromBrain({
    agentName,
    skills,
    directory,
    disabledReason,
    pending,
    onAdd,
}: {
    agentName: string
    skills: BrainSkill[]
    directory: AudienceDirectory
    disabledReason?: string
    pending: boolean
    onAdd: (skill: BrainSkill) => void
}) {
    const t = useTranslations('agent.agentPanelSkills')
    const tAudience = useTranslations('brain.skills.audience')
    const summary = useAudienceSummary(directory)
    const [open, setOpen] = useState(false)
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <TooltipDisabledReason reason={disabledReason}>
                <PopoverTrigger asChild>
                    <Button size="sm" variant="outline" disabled={!!disabledReason || pending}>
                        <BrainIcon className="size-3.5 me-1" /> {t('fromBrain')}
                    </Button>
                </PopoverTrigger>
            </TooltipDisabledReason>
            <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-0 pt-2">
                <Command>
                    <PickerSearchRow placeholder={t('fromBrainSearch')} />
                    <CommandList className="max-h-80 border-t border-border/50 pt-1">
                        <CommandEmpty>{skills.length === 0 ? t('fromBrainEmpty', { name: agentName }) : tAudience('empty')}</CommandEmpty>
                        {skills.length > 0 && (
                            <CommandGroup heading={t('fromBrainHeading', { name: agentName })}>
                                {skills.map(skill => (
                                    <CommandItem
                                        key={skill.slug}
                                        value={`${skill.name} ${skill.slug}`}
                                        onSelect={() => {
                                            onAdd(skill)
                                            setOpen(false)
                                        }}
                                        className={cn(PICKER_ITEM, 'items-start')}
                                    >
                                        <LayersIcon className="mt-0.5 size-4 text-muted-foreground" />
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate">{skill.name}</span>
                                            <span className="truncate text-xs text-muted-foreground">{t('usedBySummary', { summary: summary(skill.audience) })}</span>
                                        </span>
                                        <PlusIcon className="mt-0.5 size-3.5 text-muted-foreground" />
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}

// Where the coworker gets a skill of the Brain from: its Box, or the whole workspace. Named, no badge.
export function BrainSkillOrigin({ audience, coworker, directory }: { audience: SkillAudience; coworker: AudienceMember; directory: AudienceDirectory }) {
    const t = useTranslations('agent.agentPanelSkills')
    const boxLabel = useBoxLabel()
    const reason = reasonOf(audience, coworker)
    if (reason !== 'everyone' && reason !== 'box') return null
    const box = directory.boxes.find(item => item.id === coworker.spaceId) ?? null
    return (
        <Badge size="xs" tone="neutral" glow={false}>
            {reason === 'everyone' ? t('reasonWorkspace') : boxLabel(box)}
        </Badge>
    )
}

// Only a coworker named in the audience can leave it from here: one its Box or the whole workspace
// gives the skill to is changed in the Brain, and the button says so.
export function RemoveFromBrainSkill({
    audience,
    coworker,
    directory,
    manageReason,
    pending,
    onRemove,
}: {
    audience: SkillAudience
    coworker: AudienceMember
    directory: AudienceDirectory
    manageReason?: string
    pending: boolean
    onRemove: () => void
}) {
    const t = useTranslations('agent.agentPanelSkills')
    const boxLabel = useBoxLabel()
    const why = reasonOf(audience, coworker)
    const box = directory.boxes.find(item => item.id === coworker.spaceId) ?? null
    const reason = why === 'everyone' ? t('removeFromWorkspace') : why === 'box' ? t('removeFromBox', { box: boxLabel(box) }) : manageReason
    return (
        <TooltipDisabledReason reason={reason}>
            <Button
                size="sm"
                variant="ghost"
                disabled={!!reason}
                loading={pending}
                onClick={event => {
                    event.stopPropagation()
                    onRemove()
                }}
            >
                {t('remove')}
            </Button>
        </TooltipDisabledReason>
    )
}
