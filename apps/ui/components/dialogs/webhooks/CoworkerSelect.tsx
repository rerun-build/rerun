'use client'

import { useMemo, useState } from 'react'

import { AgentBuddy } from '@rerun/ui/iso-grid'
import { useTranslations } from 'next-intl'

import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { PICKER_ITEM, PickerSearchRow, useDialogPortal } from '@/components/ui/command-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChevronDownIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useBoardStore } from '@/stores/board.store'

// Null for every coworker of the workspace, the ones to come included.
export type CoworkerScope = string[] | null

export function useWorkspaceCoworkers(): { id: string; name: string }[] {
    const agents = useBoardStore(s => s.agents)
    return useMemo(() => agents.filter(agent => agent.kind !== 'foreman').map(agent => ({ id: agent.id, name: agent.name })), [agents])
}

// One field for "who": every coworker, or the ones ticked. Ticking a name narrows the scope, and
// unticking the last one widens it back to everyone rather than leaving a webhook that never fires.
export function CoworkerSelect({ value, onChange, disabled = false }: { value: CoworkerScope; onChange: (value: CoworkerScope) => void; disabled?: boolean }) {
    const t = useTranslations('dialogs.webhooks.coworkers')
    const [open, setOpen] = useState(false)
    const { triggerRef, container, capture } = useDialogPortal()
    const onOpenChange = (next: boolean) => {
        if (next) capture()
        setOpen(next)
    }
    const coworkers = useWorkspaceCoworkers()
    const picked = value === null ? [] : coworkers.filter(coworker => value.includes(coworker.id))
    const toggle = (id: string) => {
        if (value === null) return onChange([id])
        const next = value.includes(id) ? value.filter(other => other !== id) : [...value, id]
        onChange(next.length === 0 ? null : next)
    }

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild disabled={disabled}>
                <button
                    ref={triggerRef}
                    type="button"
                    className="flex h-9 w-full items-center gap-2 rounded-lg border border-input bg-transparent ps-3 pe-2 text-start text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
                >
                    {picked.length > 0 && (
                        <span className="flex shrink-0 items-center">
                            {picked.slice(0, 3).map((coworker, index) => (
                                <AgentBuddy key={coworker.id} agentId={coworker.id} size={18} animated={false} facing="right" className={cn(index > 0 && '-ms-2')} />
                            ))}
                        </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{picked.length === 0 ? t('all') : picked.map(coworker => coworker.name).join(', ')}</span>
                    <ChevronDownIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
                </button>
            </PopoverTrigger>
            <PopoverContent container={container} align="start" className="w-(--radix-popover-trigger-width) p-0">
                <Command>
                    <PickerSearchRow placeholder={t('search')} />
                    <CommandList className="border-t border-border/50 pt-1">
                        <CommandEmpty>{t('empty')}</CommandEmpty>
                        <CommandItem value={t('all')} onSelect={() => onChange(null)} className={PICKER_ITEM}>
                            <Checkbox size="sm" checked={value === null} className="pointer-events-none" />
                            <span className="flex-1 truncate">{t('all')}</span>
                            <span className="text-xs text-muted-foreground">{coworkers.length}</span>
                        </CommandItem>
                        <CommandSeparator className="my-1" />
                        {coworkers.map(coworker => (
                            <CommandItem key={coworker.id} value={`${coworker.name} ${coworker.id}`} onSelect={() => toggle(coworker.id)} className={PICKER_ITEM}>
                                <Checkbox size="sm" checked={value !== null && value.includes(coworker.id)} className="pointer-events-none" />
                                <AgentBuddy agentId={coworker.id} size={20} animated={false} facing="right" />
                                <span className="flex-1 truncate">{coworker.name}</span>
                            </CommandItem>
                        ))}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    )
}
