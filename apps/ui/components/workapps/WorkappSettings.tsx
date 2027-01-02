'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { PanelList, PanelRadioGroup, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BoxIcon, HistoryIcon, TableIcon, Trash2Icon, UserIcon, UsersIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { WORKAPP_GLYPHS, WorkappIcon } from './WorkappIcon'
import { WORKAPP_ICONS, type Workapp, type WorkappVisibility } from './types'

const VISIBILITY_ICONS: Record<WorkappVisibility, typeof UsersIcon> = { everyone: UsersIcon, boxes: BoxIcon, members: UserIcon }
const VISIBILITIES: WorkappVisibility[] = ['everyone', 'boxes', 'members']

type WorkappSettingsProps = {
    workapp: Workapp
    onChange: (patch: Partial<Pick<Workapp, 'name' | 'icon' | 'visibility'>>) => void
    onDelete: () => void
}

/** What a member sets on a Workapp: its name and icon, who opens it, and what it is allowed to touch. How it looks and works is asked to the coworker. */
export function WorkappSettings({ workapp, onChange, onDelete }: WorkappSettingsProps) {
    const t = useTranslations('workapps.settings')
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
            <div className="flex items-center gap-3">
                <WorkappIcon workapp={workapp} size="lg" />
                <Input aria-label={t('name')} value={workapp.name} onChange={event => onChange({ name: event.target.value })} className="min-w-0 flex-1" />
            </div>

            <PanelSection label={t('icon')}>
                <div role="radiogroup" aria-label={t('icon')} className="flex flex-wrap gap-1.5">
                    {WORKAPP_ICONS.map(name => {
                        const Glyph = WORKAPP_GLYPHS[name]
                        const picked = name === workapp.icon
                        return (
                            <button
                                key={name}
                                type="button"
                                role="radio"
                                aria-checked={picked}
                                aria-label={name}
                                onClick={() => onChange({ icon: name })}
                                className={cn('flex size-9 items-center justify-center rounded-lg transition-colors duration-(--motion-fast) ease-standard', picked ? 'bg-foreground text-background' : 'bg-muted/50 text-muted-foreground hover:bg-accent hover:text-foreground')}
                            >
                                <Glyph className="size-4" />
                            </button>
                        )
                    })}
                </div>
            </PanelSection>

            <PanelSection label={t('visibility.label')}>
                <PanelRadioGroup label={t('visibility.label')}>
                    {VISIBILITIES.map(visibility => (
                        <PanelRow key={visibility} icon={VISIBILITY_ICONS[visibility]} title={t(`visibility.${visibility}`)} checked={workapp.visibility === visibility} onClick={() => onChange({ visibility })} />
                    ))}
                </PanelRadioGroup>
            </PanelSection>

            <PanelSection label={t('tables.label')}>
                <PanelList>
                    {workapp.tables.map(table => (
                        <PanelRow key={table.name} icon={TableIcon} title={<span className="font-mono text-[13px]">{table.name}</span>} meta={t(`tables.${table.access}`)} />
                    ))}
                </PanelList>
            </PanelSection>

            {workapp.wakes.length > 0 && (
                <PanelSection label={t('wakes.label')}>
                    <PanelList>
                        {workapp.wakes.map(wake => (
                            <PanelRow key={wake.id} leading={<CoworkerFace agentId={wake.agentId} size={28} />} title={wake.label} description={wake.agentName} />
                        ))}
                    </PanelList>
                </PanelSection>
            )}

            <PanelSection label={t('versions.label')}>
                <PanelList>
                    <PanelRow icon={HistoryIcon} title={t('versions.current', { version: workapp.version })} onClick={() => {}} />
                </PanelList>
            </PanelSection>

            <Button variant="ghost" size="sm" onClick={onDelete} className="self-start text-destructive hover:text-destructive">
                <Trash2Icon />
                {t('delete')}
            </Button>
        </div>
    )
}
