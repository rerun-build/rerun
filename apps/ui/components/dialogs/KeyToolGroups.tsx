'use client'

import { Input } from '@/components/ui/input'
import { PanelList } from '@/components/ui/panel-list'
import { PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR, PanelRow } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { breakableAfter } from '@/lib/breakable-text'
import { BrainIcon, ChevronRightIcon, ClockIcon, DatabaseIcon, KeyIcon, MessageSquareIcon, UserRoundIcon } from '@/lib/icons'
import { everyGroupOn, TOOL_GROUPS, TOOL_LEVELS, toolsOfGrant, toolsOfGroup, type ToolAccess, type ToolGrant, type ToolGroup, type ToolLevel } from '@/lib/mcp/key-access'
import { cn } from '@/lib/utils'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { Fragment, useState, type ComponentType, type ReactNode } from 'react'

type GroupsProps = { levels: ToolAccess; onLevelsChange: (levels: ToolAccess) => void }

const GROUP_ICONS: Record<ToolGroup, ComponentType<{ className?: string }>> = {
    coworkers: UserRoundIcon,
    conversations: MessageSquareIcon,
    memory: BrainIcon,
    databases: DatabaseIcon,
    automations: ClockIcon,
    vault: KeyIcon,
}

const isPicked = (grant: ToolGrant): grant is string[] => typeof grant !== 'string'

// Ticking exactly what a level opens is that level.
function settled(group: ToolGroup, tools: string[]): ToolGrant {
    const { read, write } = toolsOfGroup(group)
    const reads = tools.filter(tool => read.includes(tool)).length
    const writes = tools.length - reads
    if (tools.length === 0) return 'none'
    if (reads === read.length && writes === 0) return 'read'
    return reads === read.length && writes === write.length ? 'write' : tools
}

function withTool(group: ToolGroup, grant: ToolGrant, tool: string, on: boolean): ToolGrant {
    const held = toolsOfGrant(group, grant)
    return settled(group, on ? [...new Set([...held, tool])] : held.filter(other => other !== tool))
}

function useFolds(levels: ToolAccess) {
    const [open, setOpen] = useState<readonly ToolGroup[]>(() => TOOL_GROUPS.filter(group => isPicked(levels[group])))
    return { isOpen: (group: ToolGroup) => open.includes(group), toggle: (group: ToolGroup) => setOpen(open.includes(group) ? open.filter(other => other !== group) : [...open, group]) }
}

function GroupName({ group }: { group: ToolGroup }) {
    const t = useTranslations('dialogs.apiKeys')
    const GroupIcon = GROUP_ICONS[group]
    return (
        <>
            <GroupIcon className="hidden size-4 shrink-0 text-muted-foreground @md:block" />
            <span className="min-w-0 truncate text-sm font-medium">{t(`groups.${group}`)}</span>
        </>
    )
}

// Drawn over the row, so it stays one line above the name when the level goes under it.
function GroupSeparator() {
    return <span aria-hidden className={cn('pointer-events-none absolute start-[2.6rem] end-0 top-0 @md:start-[4.25rem]', PANEL_ROW_SEPARATOR)} />
}

// Over the tools a search found, a group is only their title: its level would also change the ones left out.
function FoundGroupRow({ group }: { group: ToolGroup }) {
    return (
        <div className="group/row relative flex items-center gap-2.5 py-3 ps-[2.6rem] pe-4">
            <GroupSeparator />
            <GroupName group={group} />
        </div>
    )
}

// The level stays in line with the ones of the tools, on the right. It goes under the name only where both
// do not fit, on a phone in a language with longer words: a cut name would not say what the key opens.
function GroupRow({ group, open, onToggle, actions }: { group: ToolGroup; open: boolean; onToggle: () => void; actions: ReactNode }) {
    return (
        <div className={cn('group/row relative flex flex-wrap items-center py-1.5 ps-4 pe-4', PANEL_ROW_HOVER)}>
            <GroupSeparator />
            <button type="button" aria-expanded={open} onClick={onToggle} className="-my-1.5 flex max-w-full min-w-0 flex-auto items-center gap-2.5 py-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform ease-standard duration-(--motion-fast)', open && 'rotate-90 rtl:-rotate-90')} />
                <GroupName group={group} />
            </button>
            <span className="relative ms-auto flex shrink-0 items-center ps-1">{actions}</span>
        </div>
    )
}

function ToolRow({ tool, children }: { tool: string; children: ReactNode }) {
    return (
        <div className={cn('flex min-h-9 items-center gap-3 py-1 ps-[2.6rem] pe-4 @md:ps-[4.25rem]', PANEL_ROW_HOVER)}>
            <span className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">
                <bdi dir="ltr">{breakableAfter('_', tool)}</bdi>
            </span>
            {children}
        </div>
    )
}

// Stripe's restricted key: a search, a line for everything, then the same choice on a group and on each of its lines.
export function KeyToolGroups({ levels, onLevelsChange }: GroupsProps) {
    const t = useTranslations('dialogs.apiKeys')
    const { isOpen, toggle } = useFolds(levels)
    const [query, setQuery] = useState('')
    const needle = query.trim().toLowerCase().replaceAll(' ', '_')
    const levelOptions = (options: readonly ToolLevel[]) => options.map(level => ({ value: level, label: t(`levels.${level}`) }))
    const shared = TOOL_GROUPS.every(group => levels[group] === levels.coworkers) && !isPicked(levels.coworkers) ? levels.coworkers : null
    const found = TOOL_GROUPS.map(group => {
        const { read, write } = toolsOfGroup(group)
        return { group, read, tools: [...read, ...write].filter(tool => tool.includes(needle)) }
    }).filter(({ tools }) => tools.length > 0)

    return (
        <div className="space-y-2">
            <Input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => event.key === 'Enter' && event.preventDefault()} placeholder={t('tools.search')} aria-label={t('tools.search')} />
            <PanelList className="@container">
                {!needle && <PanelRow title={t('tools.all')} actions={<Segmented variant="compact" label={t('tools.all')} value={shared} onChange={level => onLevelsChange(everyGroupOn(level))} options={levelOptions(TOOL_LEVELS)} />} />}
                {found.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t('tools.noMatch')}</p>}
                {found.map(({ group, read, tools }) => {
                    const grant = levels[group]
                    const set = (next: ToolGrant) => onLevelsChange({ ...levels, [group]: next })
                    const open = !!needle || isOpen(group)
                    return (
                        <Fragment key={group}>
                            {needle ? (
                                <FoundGroupRow group={group} />
                            ) : (
                                <GroupRow group={group} open={open} onToggle={() => toggle(group)} actions={<Segmented variant="compact" label={t(`groups.${group}`)} value={isPicked(grant) ? null : grant} onChange={set} options={levelOptions(TOOL_LEVELS)} />} />
                            )}
                            <AnimatedSize>
                                {open && (
                                    <div className="pb-2">
                                        {tools.map(tool => {
                                            const side = read.includes(tool) ? 'read' : 'write'
                                            return (
                                                <ToolRow key={tool} tool={tool}>
                                                    <Segmented variant="compact" label={tool} value={toolsOfGrant(group, grant).includes(tool) ? side : 'none'} onChange={level => set(withTool(group, grant, tool, level !== 'none'))} options={levelOptions(['none', side])} />
                                                </ToolRow>
                                            )
                                        })}
                                    </div>
                                )}
                            </AnimatedSize>
                        </Fragment>
                    )
                })}
            </PanelList>
        </div>
    )
}
