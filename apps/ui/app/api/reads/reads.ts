import { readClientSettings, readConsolePart, readOrganizationPayments } from '@rerun/cloud/organizations.server'
import { rowFilterSchema } from '@rerun/contracts'
import { z } from 'zod'

import { readAgentTableRowsAction, recallMemoriesAction } from '@/app/api/_actions/agent.actions'
import { listRowFilesAction, listTableViewsAction, readTableGroupsAction, readTableSourcesAction } from '@/app/api/_actions/data-views.actions'
import { listFilesAction, readFileAction, readFileHeadAction } from '@/app/api/_actions/file.actions'
import { listAgentSessionsAction, listFinishedThreadsAction } from '@/app/api/_actions/session.actions'
import { listCatalogServicesAction, searchServicesAction } from '@/app/api/_actions/services.actions'
import { readTaughtRunAction, readTaughtTaskAction } from '@/app/api/_actions/taught-tasks.actions'
import { readWorkspaceTableRowsAction } from '@/app/api/_actions/workspace-db.actions'
import { listWorkspaceFilesAction } from '@/app/api/_actions/workspace-file.actions'
import { historyCursorSchema, historyOptionsSchema, sessionHistoryFilterSchema } from '@/lib/chat/history-filter'
import { readRerunLibrary } from '@/lib/templates/rerun-library'

const agentId = z.string().min(1).max(64)
const taskSlug = z.string().min(1).max(200)
const table = z.string().min(1)
const path = z.string()
const scope = z.discriminatedUnion('kind', [z.object({ kind: z.literal('agent'), agentId }), z.object({ kind: z.literal('shared') })])
const where = z.array(rowFilterSchema).optional()
const rowsParams = z.object({ limit: z.number().int().positive(), offset: z.number().int().min(0), sort: z.string().optional(), dir: z.enum(['asc', 'desc']).optional(), q: z.string().optional(), columns: z.array(z.string()).optional(), where })
const groupsParams = z.object({ groupBy: z.string(), sum: z.string().optional(), q: z.string().optional(), where })
const sourceRows = z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
const clientId = z.tuple([z.number().int().positive()])
const threadPage = z.object({ filter: sessionHistoryFilterSchema, before: historyCursorSchema, options: historyOptionsSchema })
const finishedThreads = z.object({ filter: sessionHistoryFilterSchema, options: historyOptionsSchema, days: z.number().int().positive() })
const catalogPage = z.object({ category: z.string().optional(), limit: z.number().int().positive(), offset: z.number().int().min(0) })

type HubRead = { args: z.ZodType<unknown[]>; run: (...args: never[]) => Promise<unknown> }

function read<A extends unknown[], R>(args: z.ZodType<A>, run: (...args: A) => Promise<R>) {
    return { args, run }
}

// The reads of a panel that `/api/bootstrap` cannot name: they take a path, a search or filters, which
// neither fit an id nor belong in an address. Each one is the action it replaces, guards included, out
// of the queue where Next runs a page's actions one after the other.
export const HUB_READS = {
    agentFiles: read(z.tuple([agentId, path, z.boolean()]), listFilesAction),
    agentFile: read(z.tuple([agentId, path]), readFileAction),
    agentFileHead: read(z.tuple([agentId, path]), readFileHeadAction),
    sharedFiles: read(z.tuple([path]), dir => listWorkspaceFilesAction(dir)),
    agentTableRows: read(z.tuple([agentId, table, rowsParams]), readAgentTableRowsAction),
    sharedTableRows: read(z.tuple([table, rowsParams]), readWorkspaceTableRowsAction),
    tableViews: read(z.tuple([scope, table]), listTableViewsAction),
    tableGroups: read(z.tuple([scope, table, groupsParams]), readTableGroupsAction),
    tableSources: read(z.tuple([scope, sourceRows]), readTableSourcesAction),
    rowFiles: read(z.tuple([scope, table, z.union([z.number(), z.string()])]), listRowFilesAction),
    threadPage: read(z.tuple([agentId, threadPage]), (id, { filter, before, options }) => listAgentSessionsAction(id, filter, before, options)),
    finishedThreads: read(z.tuple([agentId, finishedThreads]), (id, { filter, options, days }) => listFinishedThreadsAction(id, filter, options, days)),
    memoryRecall: read(z.tuple([agentId, z.string().min(1)]), (id, query) => recallMemoriesAction(id, query)),
    taughtTask: read(z.tuple([agentId, taskSlug]), readTaughtTaskAction),
    taughtRun: read(z.tuple([agentId, taskSlug, z.string().min(1).max(200)]), readTaughtRunAction),
    catalogPage: read(z.tuple([catalogPage]), listCatalogServicesAction),
    organizationPayments: read(z.tuple([z.string().max(300).nullable()]), readOrganizationPayments),
    organizationApiKeys: read(z.tuple([]), () => readConsolePart('apiKeys')),
    organizationWebhooks: read(z.tuple([]), () => readConsolePart('webhooks')),
    organizationSeatPrice: read(z.tuple([]), () => readConsolePart('seatPrice')),
    clientAccess: read(clientId, id => readClientSettings('access', id)),
    clientModels: read(clientId, id => readClientSettings('models', id)),
    clientAiData: read(clientId, id => readClientSettings('aiData', id)),
    clientProApps: read(clientId, id => readClientSettings('proApps', id)),
    clientReplays: read(clientId, id => readClientSettings('replays', id)),
    rerunLibrary: read(z.tuple([]), readRerunLibrary),
    catalogSearch: read(z.tuple([agentId, z.string()]), (id, query) => searchServicesAction(id, query)),
} satisfies Record<string, HubRead>

export type HubReadName = keyof typeof HUB_READS
export type HubReadArgs<K extends HubReadName> = Parameters<(typeof HUB_READS)[K]['run']>
export type HubReadAnswer<K extends HubReadName> = Awaited<ReturnType<(typeof HUB_READS)[K]['run']>>

export type HubReadLine = { data: unknown } | { error: string }

// The read asked for, ready to run, or null for a name or arguments of another shape.
export function parseHubRead(body: unknown): { name: HubReadName; run: () => Promise<unknown> } | null {
    const asked = z.object({ name: z.string(), args: z.unknown() }).safeParse(body)
    if (!asked.success || !Object.hasOwn(HUB_READS, asked.data.name)) return null
    const name = asked.data.name as HubReadName
    const { args, run } = HUB_READS[name] as unknown as { args: z.ZodType<unknown[]>; run: (...args: unknown[]) => Promise<unknown> }
    const parsed = args.safeParse(asked.data.args)
    return parsed.success ? { name, run: () => run(...parsed.data) } : null
}
