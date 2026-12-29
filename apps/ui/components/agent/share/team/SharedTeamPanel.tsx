'use client'

import type { AgentSharePreview, SharedCoworkers, TemplateConnector } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { ScrollFade } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useMemo, useState, type ReactNode } from 'react'

import { SharedAgentBoard } from '@/components/agent/share/SharedAgentBoard'
import { useSharedAgentCardProps } from '@/components/agent/share/shared-agent-contents'
import { useCoworkerNames } from '@/components/agent/share/useCoworkerNames'
import { TemplateDetailAgentCard } from '@/components/templates/TemplateDetailAgentCard'
import { Icon } from '@/components/ui/icon'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { ChevronDownIcon } from '@/lib/icons'
import { serviceIconProps } from '@/lib/services/icons'
import { cn } from '@/lib/utils'

const ROW_APPS = 3
// Past that the board zooms out until nobody can be told apart: the list under it names everyone.
const BOARD_COWORKERS = 6

// What a link carrying several coworkers opens on: who comes, then one button for all of them.
export function SharedTeamPanel({ preview, footer }: { preview: SharedCoworkers; footer: ReactNode }) {
    const { coworkers } = preview
    const connectors = useMemo(() => uniqueConnectors(coworkers), [coworkers])
    const agents = useMemo(() => coworkers.slice(0, BOARD_COWORKERS).map(coworker => coworker.agent), [coworkers])
    return (
        <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
            <ScrollFade className="min-h-0 flex-1">
                <SharedAgentBoard agents={agents} connectors={connectors} />
                <div className="flex flex-col gap-5 p-5">
                    <TeamTitle preview={preview} />
                    <CoworkerRows coworkers={coworkers} />
                    {connectors.length > 0 && <AppsToConnect connectors={connectors} />}
                </div>
            </ScrollFade>
            {footer}
        </div>
    )
}

function uniqueConnectors(coworkers: AgentSharePreview[]): TemplateConnector[] {
    return [...new Map(coworkers.flatMap(coworker => coworker.connectors).map(connector => [connector.slug, connector])).values()]
}

function TeamTitle({ preview: { coworkers, sharedBy } }: { preview: SharedCoworkers }) {
    const t = useTranslations('agent.sharedTeam')
    const namesOf = useCoworkerNames()
    const count = coworkers.length
    return (
        <div className="space-y-1.5">
            <h2 className="text-lg font-medium text-balance">{namesOf(coworkers.map(coworker => coworker.agent.name))}</h2>
            <p className="text-sm text-muted-foreground">{sharedBy ? t('sentBy', { name: sharedBy, count }) : t('sentBySomeone', { count })}</p>
        </div>
    )
}

function CoworkerRows({ coworkers }: { coworkers: AgentSharePreview[] }) {
    const [openKey, setOpenKey] = useState<string | null>(null)
    return (
        <PanelList>
            {coworkers.map(coworker => (
                <CoworkerRow key={coworker.agent.key} coworker={coworker} open={openKey === coworker.agent.key} onToggle={() => setOpenKey(current => (current === coworker.agent.key ? null : coworker.agent.key))} />
            ))}
        </PanelList>
    )
}

function CoworkerRow({ coworker, open, onToggle }: { coworker: AgentSharePreview; open: boolean; onToggle: () => void }) {
    const { agent, connectors } = coworker
    const { comesWith, notes } = useSharedAgentCardProps(coworker)
    return (
        <>
            <PanelRow
                leading={<CoworkerFace agentId={agent.key} size={32} />}
                title={agent.name}
                description={<span className="line-clamp-1">{agent.description}</span>}
                onClick={onToggle}
                actions={
                    <>
                        <span className="flex -space-x-1.5 max-sm:hidden">
                            {connectors.slice(0, ROW_APPS).map(connector => (
                                <Icon key={connector.slug} {...serviceIconProps(connector.icon)} size="xs" />
                            ))}
                        </span>
                        <ChevronDownIcon className={cn('ms-2 size-3.5 text-muted-foreground transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-180')} />
                    </>
                }
            />
            <AnimatedSize>
                {open && (
                    <div className="px-3 pb-3">
                        <TemplateDetailAgentCard agent={agent} connectors={connectors} comesWith={comesWith} notes={notes} />
                    </div>
                )}
            </AnimatedSize>
        </>
    )
}

function AppsToConnect({ connectors }: { connectors: TemplateConnector[] }) {
    const t = useTranslations('agent.sharedTeam')
    return (
        <PanelSection label={t('apps')}>
            <div className="flex flex-wrap gap-1.5">
                {connectors.map(connector => (
                    <TooltipLabeled key={connector.slug} label={connector.name}>
                        <Icon {...serviceIconProps(connector.icon)} size="sm" />
                    </TooltipLabeled>
                ))}
            </div>
        </PanelSection>
    )
}
