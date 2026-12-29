'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'

import { pickedState } from './team-boxes'
import type { ShareTeamFlow, TeamBox } from './useShareTeamFlow'

export function ShareTeamList({ boxes, flow }: { boxes: TeamBox[]; flow: ShareTeamFlow }) {
    const t = useTranslations('agent.shareTeam')
    return (
        <div className="flex flex-col gap-5">
            {boxes.map(box => {
                const state = pickedState(box, flow)
                return (
                    <PanelSection
                        key={box.id}
                        label={box.name}
                        aside={
                            box.members.length > 1 && (
                                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => flow.pickAll(box.members.map(member => member.id), state !== true)}>
                                    {state === true ? t('clear') : t('selectAll')}
                                </Button>
                            )
                        }
                    >
                        <PanelList>
                            {box.members.map(member => {
                                const on = flow.isPicked(member.id)
                                return (
                                    <PanelRow
                                        key={member.id}
                                        leading={
                                            <span className={cn('transition-opacity duration-(--motion-base) ease-standard', !on && 'opacity-45')}>
                                                <CoworkerFace agentId={member.id} size={32} mood={on ? 'idle' : 'asleep'} />
                                            </span>
                                        }
                                        title={<span className={on ? undefined : 'text-muted-foreground'}>{member.name}</span>}
                                        description={<span className="line-clamp-1">{member.description}</span>}
                                        actions={<Checkbox size="sm" checked={on} tabIndex={-1} aria-label={member.name} className="pointer-events-none" />}
                                        disabled={!on && flow.full}
                                        onClick={() => flow.toggle(member.id)}
                                    />
                                )
                            })}
                        </PanelList>
                    </PanelSection>
                )
            })}
        </div>
    )
}
