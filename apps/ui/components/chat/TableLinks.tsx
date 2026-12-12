'use client'

import { TableIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { humanizeTableName, type TableRef, type TableTarget } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { createContext, useContext, type ReactNode } from 'react'

/** The tables the turn being read touched, so its prose can open them where it names them in code style. */
export const TouchedTablesContext = createContext<TableRef[]>([])
export const useTouchedTables = () => useContext(TouchedTablesContext)

export const CHAT_TABLE_TAG = 'chat-table-link'
export const CHAT_TABLE_NAME_ATTRIBUTE = 'table'

type InlineNode = { type?: string; value?: string; data?: Record<string, unknown>; children?: InlineNode[] }

/** Turns `leads` written in code style into a link, when the turn touched a table of that name. */
export function remarkTableLinks(options?: { tables?: TableRef[] }) {
    const names = new Map((options?.tables ?? []).map(ref => [ref.table.toLowerCase(), ref.table]))
    return (tree: InlineNode) => {
        if (!names.size) return
        const visit = (node: InlineNode) => {
            const table = node.type === 'inlineCode' && node.value ? names.get(node.value.trim().toLowerCase()) : undefined
            if (table) node.data = { ...node.data, hName: CHAT_TABLE_TAG, hProperties: { [CHAT_TABLE_NAME_ATTRIBUTE]: table }, hChildren: [{ type: 'text', value: node.value }] }
            if (node.type !== 'link') node.children?.forEach(visit)
        }
        visit(tree)
    }
}

/** A table named in the prose, opened like a file path is. */
export function ProseTableLink({ children, table, agentId }: { children?: ReactNode; table?: string; agentId?: string }) {
    const t = useTranslations('chat.tableLinks')
    const ref = useTouchedTables().find(candidate => candidate.table === table)
    const open = useOpenTable(agentId)
    if (!ref || !open) {
        return (
            <code data-streamdown="inline-code" className="rounded bg-muted px-1.5 py-0.5 font-mono text-sm">
                {children}
            </code>
        )
    }
    return (
        <button type="button" data-streamdown="link" title={t('openTable', { table: humanizeTableName(ref.table) })} onClick={() => open(ref)} className="inline-flex items-baseline gap-[0.3em] font-medium text-primary underline">
            <TableIcon className="size-[0.85em] shrink-0 self-center" />
            {humanizeTableName(ref.table)}
        </button>
    )
}

/** Where the conversation opens a table when it is not a coworker's on the board (the Chief of Staff). */
export const OpenTableContext = createContext<((target: TableTarget) => void) | undefined>(undefined)

/** What opens a table of this coworker, or undefined where no board is listening (a read-only transcript). */
export function useOpenTable(agentId?: string): ((target: TableTarget) => void) | undefined {
    const override = useContext(OpenTableContext)
    const onBoard = useBoardStore(state => !!state.agents.find(a => a.id === agentId)?.spaceId)
    const openAgentData = useBoardStore(state => state.openAgentData)
    const openKnowledgeBase = useWorkspaceSettingsStore(state => state.openKnowledgeBase)
    if (override) return override
    if (!onBoard || !agentId) return undefined
    return target => (target.scope === 'shared' ? openKnowledgeBase('database', target.table, target.view) : openAgentData(agentId, target.table, target.view))
}

/** The table a SQL step touched, named after its label and opened from there. */
export function StepTableLink({ refs, agentId }: { refs: TableRef[]; agentId?: string }) {
    const t = useTranslations('chat.tableLinks')
    const open = useOpenTable(agentId)
    return (
        <span className="pointer-events-auto flex min-w-0 items-center gap-1.5">
            {refs.map(ref => (
                <button
                    key={`${ref.scope}:${ref.table}`}
                    type="button"
                    disabled={!open}
                    title={t('openTable', { table: humanizeTableName(ref.table) })}
                    onClick={() => open?.(ref)}
                    className="inline-flex min-w-0 items-center gap-1 rounded px-0.5 font-medium text-foreground underline decoration-muted-foreground/50 underline-offset-2 enabled:hover:decoration-foreground disabled:no-underline"
                >
                    <TableIcon className="size-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">{humanizeTableName(ref.table)}</span>
                </button>
            ))}
        </span>
    )
}
