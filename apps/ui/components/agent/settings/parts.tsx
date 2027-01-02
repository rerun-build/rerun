'use client'

import { AgentVariables } from '@/components/agent/AgentVariables'
import { CoworkerBackups } from '@/components/agent/backups/CoworkerBackups'
import { CoworkerRoutes } from '@/components/agent/routes/CoworkerRoutes'
import { SharedLinksList } from '@/components/agent/share/SharedLinksList'
import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MarkdownEditorDialog } from '@/components/ui/markdown-editor-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { modelName } from '@/lib/engine/ai-sources'
import type { EngineVerbosity } from '@/lib/engine/types'
import { ChevronRightIcon, ChevronsUpDownIcon, KeyIcon, LifeBuoyIcon, Link2, ZapIcon } from '@/lib/icons'
import { MEMBER_INSTRUCTIONS_MAX, VERBOSITY_LEVELS } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState, type ComponentType, type ReactNode } from 'react'

import type { AgentSettingsDetail, AgentSettingsProps, InstructionsSetting } from './types'

// `body` is null while the setting is read: its row holds its place and does not open yet.
type DetailEntry = { id: AgentSettingsDetail; icon: ComponentType<{ className?: string }>; title: string; value: ReactNode; body: ReactNode }

const READING = <Skeleton className="my-0.5 h-3 w-24" />

// The settings too big for a row: their title, what they are set to in a few words, and what opens.
export function useSettingsDetails({ routes, backups, links, variables }: AgentSettingsProps): Partial<Record<AgentSettingsDetail, DetailEntry>> {
    const t = useTranslations('agent.agentPanelSettings.rows')
    const { name: brandName } = useBrand()

    const routesEntry = (): DetailEntry | undefined => {
        if (!routes) return undefined
        const row = { id: 'routes' as const, icon: ZapIcon, title: t('routing') }
        if (routes === 'loading') return { ...row, value: READING, body: null }
        return { ...row, value: t('routes', { count: (routes.own ?? routes.inherited).length }), body: <CoworkerRoutes {...routes} /> }
    }
    const backupsEntry = (): DetailEntry | undefined => {
        if (!backups) return undefined
        const row = { id: 'backups' as const, icon: LifeBuoyIcon, title: t('backups') }
        if (backups === 'loading') return { ...row, value: READING, body: null }
        const chain = (backups.own ?? backups.workspace.backups).map(step => modelName(step.connectionId, step.model, brandName, backups.connections))
        return { ...row, value: chain.join(' → ') || t('noBackups'), body: <CoworkerBackups {...backups} titled={false} /> }
    }

    return {
        routes: routesEntry(),
        backups: backupsEntry(),
        links: links && links.shares.length > 0 ? { id: 'links', icon: Link2, title: t('links'), value: String(links.shares.length), body: <SharedLinksList {...links} /> } : undefined,
        variables: variables && variables.variables.length > 0 ? { id: 'variables', icon: KeyIcon, title: t('variables'), value: String(variables.variables.length), body: <AgentVariables {...variables} titled={false} /> } : undefined,
    }
}

// The end of a row, as tall as its icon: a row of one line keeps the height of its neighbours.
export function RowEnd({ children }: { children: ReactNode }) {
    return <span className="flex min-h-10 items-center">{children}</span>
}

export function RowChevron() {
    return (
        <RowEnd>
            <ChevronRightIcon className="size-4 text-muted-foreground" />
        </RowEnd>
    )
}

export function ReplyLengthMenu({ value, onChange, readOnlyReason }: { value: EngineVerbosity; onChange: (value: EngineVerbosity) => void; readOnlyReason?: string }) {
    const t = useTranslations('agent.agentPanelSettings')
    return (
        <DropdownMenu>
            <TooltipDisabledReason reason={readOnlyReason}>
                <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="xs" disabled={!!readOnlyReason} aria-label={t('rows.replyLength')} className="-me-2 font-normal text-muted-foreground">
                        {t(`verbosity.${value}`)}
                        <ChevronsUpDownIcon className="size-3.5" />
                    </Button>
                </DropdownMenuTrigger>
            </TooltipDisabledReason>
            <DropdownMenuContent align="end" className="min-w-36">
                <DropdownMenuRadioGroup value={value} onValueChange={next => onChange(next as EngineVerbosity)}>
                    {VERBOSITY_LEVELS.map(level => (
                        <DropdownMenuRadioItem key={level} value={level}>
                            {t(`verbosity.${level}`)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

// Edited as plain text, to read only for who cannot change them. `label` names the row, `open` shows the editor.
export function useInstructionsEditor(instructions: InstructionsSetting | undefined) {
    const t = useTranslations('agent')
    const [session, setSession] = useState<{ id: number; initial: string } | null>(null)
    const [shown, setShown] = useState(false)
    if (!instructions) return null
    const own = instructions.kind === 'own'
    return {
        label: own ? t('memberInstructions.label') : t('agentPanelSettings.rows.instructions'),
        open: () => {
            setSession(current => ({ id: (current?.id ?? 0) + 1, initial: instructions.value }))
            setShown(true)
        },
        dialog: session && (
            <MarkdownEditorDialog
                key={session.id}
                open={shown}
                onOpenChange={setShown}
                initialValue={session.initial}
                title={own ? t('memberInstructions.dialogTitle') : t('agentPanelSettings.rows.instructions')}
                description={own ? t('memberInstructions.helper', { max: MEMBER_INSTRUCTIONS_MAX }) : undefined}
                mode={instructions.readOnlyReason ? 'read' : 'source'}
                maxLength={own ? MEMBER_INSTRUCTIONS_MAX : undefined}
                onSave={instructions.readOnlyReason ? undefined : instructions.onSave}
                emptyReason={own ? undefined : t('agentPanelSettings.instructionsRequired')}
            />
        ),
    }
}

export function DeleteButton({ remove, children }: { remove: NonNullable<AgentSettingsProps['remove']>; children: ReactNode }) {
    return (
        <TooltipDisabledReason reason={remove.disabledReason}>
            {remove.confirm(
                <Button type="button" variant="outline" size="sm" disabled={!!remove.disabledReason} className="text-destructive hover:text-destructive">
                    {children}
                </Button>
            )}
        </TooltipDisabledReason>
    )
}

// A preview opens on what the instructions say, not on the title of their first part.
export function withoutHeadings(markdown: string): string {
    return markdown.replace(/^#{1,6}[ \t].*$/gm, '').trim()
}
