import { tool, type ToolSet } from 'ai'
import { basename, relative } from 'node:path'
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { CARD_MAX_FILES, type FileCard, type FileCardEntry, type PermissionKey } from '@rerun/contracts'
import { AGENT_HIDDEN_TABLES, getAgentDb } from '../../db/agentDb.js'
import { getSharedDb, SHARED_HIDDEN_TABLES } from '../../db/sharedDb.js'
import { deleteView, findView, listViews, saveView } from '../../db/tableViews.js'
import { workspaceDir } from '../../config/paths.js'
import { resolveScopedPath } from '../file-scope.js'
import type { RunContext } from '../../runtime/context.js'
import { buildTableCard, tableCardInput, tableDisplayInput, tableTargetInput } from './table-card.js'
import { jsonTolerantArray } from './hitl.js'

export function cardTools(ctx: RunContext): ToolSet {
    const agentId = ctx.agent.id
    // These tools also serve the private database, so the role of the person behind the run is read here
    // rather than taking them away as the shared_db_ tools are.
    const database = async (scope: 'agent' | 'shared', shared: Extract<PermissionKey, 'brain.read' | 'brain.edit'>) => {
        if (scope === 'agent') return { client: await getAgentDb(agentId), hidden: AGENT_HIDDEN_TABLES }
        if (ctx.permissions && !ctx.permissions.has(shared)) throw new Error(`the role of the person you are working for does not let them ${shared === 'brain.read' ? 'read' : 'change'} the shared database`)
        return { client: await getSharedDb(), hidden: SHARED_HIDDEN_TABLES }
    }

    return {
        card_table: tool({
            description:
                'Show the user a preview card of one of the views saved on a table: its first rows, drawn the way that view draws them, and a button that opens the table on that tab. Send it right after you filled or updated a table, instead of describing the result or pasting rows into your answer. It shows only a saved view: when the table has none, or none showing the rows you mean (the top leads, the deals still open), save one first with table_view_save; the database schemas list the views each table has. It only displays: to read rows yourself, use db_query or shared_db_query.',
            inputSchema: tableCardInput,
            execute: async ({ scope, table, view: viewName, limit }) => {
                try {
                    const { client, hidden } = await database(scope, 'brain.read')
                    const view = await findView(client, table, viewName, hidden)
                    if (!view) {
                        const names = (await listViews(client, table, hidden)).map(v => v.name)
                        throw new Error(
                            names.length
                                ? `No view named "${viewName}" on ${table}. Its views: ${names.join(', ')}`
                                : `${table} has no saved view yet. Save one with table_view_save, then pass its name in view.`
                        )
                    }
                    const { id: _id, table: _table, name, position: _position, ...config } = view
                    return JSON.stringify(await buildTableCard(client, { ...config, scope, table, view: name, limit }, { hidden, workspace: workspaceDir(agentId) }))
                } catch (e) {
                    return `Could not show that table: ${(e as Error).message}`
                }
            },
        }),
        table_view_save: tool({
            description:
                'Save a named view of one of your tables (how it is drawn, which rows): a tab of the table in the app, and what card_table shows. Save one right after creating a table the user will browse. The same name replaces the view; change a view the user made only when they ask.',
            inputSchema: z.object({
                ...tableTargetInput,
                name: z.string().min(1).max(60).describe('Shown as its tab, e.g. "Pipeline"'),
                ...tableDisplayInput,
            }),
            execute: async ({ scope, table, ...input }) => {
                try {
                    const { client, hidden } = await database(scope, 'brain.edit')
                    const view = await saveView(client, table, { ...input, layout: input.layout ?? 'table' }, { hidden, replaceByName: true })
                    return `Saved the ${view.layout} view "${view.name}" on ${table}. The user sees it as a tab of the table in the app; show it in the chat with card_table and view "${view.name}".`
                } catch (e) {
                    return `Could not save that view: ${(e as Error).message}`
                }
            },
        }),
        table_view_delete: tool({
            description: 'Delete a saved view of one of your tables, by name. The rows are untouched.',
            inputSchema: z.object({ ...tableTargetInput, name: z.string().describe('Name of the view to delete') }),
            execute: async ({ scope, table, name }) => {
                try {
                    const { client } = await database(scope, 'brain.edit')
                    return (await deleteView(client, table, name)) ? `Deleted the view "${name}" of ${table}.` : `${table} has no view named "${name}".`
                } catch (e) {
                    return `Could not delete that view: ${(e as Error).message}`
                }
            },
        }),
        card_file: tool({
            description:
                'Show the user one or several files as preview tiles they can click to open, right after you produced or updated files they should look at, and before you ask them to review, approve or choose among files: every candidate of a choice (the three images, the slides of a carousel) in the same call, in the order you will refer to them. It does not read the files for you: use fs_read or shared_read.',
            inputSchema: z.object({
                files: jsonTolerantArray(
                    z
                        .array(
                            z.object({
                                path: z.string().describe('Path of the file, relative to the root of its scope'),
                                scope: z.enum(['agent', 'shared']).optional().describe("'agent' for your workspace (the default), 'shared' for the shared space"),
                            })
                        )
                        .min(1)
                        .max(CARD_MAX_FILES)
                ).describe('The files to show together, in the order the user should see them'),
            }),
            execute: async ({ files }) => {
                const shown: FileCardEntry[] = []
                const failures: string[] = []
                for (const { path, scope } of files) {
                    try {
                        shown.push(await fileCardEntry(agentId, path, scope))
                    } catch (e) {
                        failures.push(`${path}: ${(e as Error).message}`)
                    }
                }
                if (failures.length) return `Could not show ${failures.length === 1 ? 'that file' : 'those files'}, nothing was shown:\n${failures.join('\n')}`
                const card: FileCard = { kind: 'file', files: shown }
                return JSON.stringify(card)
            },
        }),
    }
}

async function fileCardEntry(agentId: string, path: string, requestedScope: FileCardEntry['scope'] | undefined): Promise<FileCardEntry> {
    const { scope, root, absolute } = await resolveScopedPath(agentId, path, requestedScope)
    const info = await stat(absolute)
    if (info.isDirectory()) throw new Error('it is a folder, not a file. Point to a file inside it.')
    // The chat opens files through the app's own proxy, which addresses them relative to the root
    // of their scope. An absolute engine path there is a 404.
    return { path: relative(root, absolute), name: basename(absolute), size: info.size, scope }
}
