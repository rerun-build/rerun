import { tool, type ToolSet } from 'ai'
import { relative } from 'node:path'
import { SHOWN_CONVERSATIONS_MAX } from '@rerun/contracts'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { ACCOUNT_HUB_TIMEOUT_MS, callHub } from '../../runtime/hub.js'
import { boxBrand, productName, productText } from '../../brand/brand.js'
import { resolveScopedPath, type FileScope } from '../file-scope.js'

const scopeInput = z.enum(['agent', 'shared']).optional().describe('"agent" for your workspace (the default), "shared" for the shared space. An absolute path names its own folder.')

// The hub reads the file relative to the root of its scope, so an absolute path copied from a listing
// or the shell is turned into that.
async function hubFileRef(agentId: string, path: string, scope: FileScope | undefined): Promise<{ path: string; scope: FileScope }> {
    const resolved = await resolveScopedPath(agentId, path, scope)
    return { path: relative(resolved.root, resolved.absolute) || '.', scope: resolved.scope }
}

export function hubTools(ctx: RunContext): ToolSet {
    const call = (name: string, args: Record<string, unknown>, timeoutMs?: number) => callHub(ctx.agent, name, args, timeoutMs)
    return {
        rerun_hub_service_search: tool({
            description:
                productText('Semantic search over the Rerun service library (Stripe, Gmail, Figma, Metricool, …) for capabilities you can install on yourself. ALWAYS call this FIRST, before building any new integration or app yourself — describe the capability you need in natural language (e.g. "schedule social media posts") and it returns the most relevant ready-made services, ranked, with whether each is already installed. If nothing relevant comes back, the library does not handle it — build the capability yourself. Finding a service is not a reason to ask the user to connect it yet.'),
            inputSchema: z.object({
                query: z.string().describe('Natural-language description of the capability you need (matched semantically, not just by keyword).'),
                category: z.string().optional().describe('Optional category filter.'),
            }),
            execute: ({ query, category }) => call('service_search', { query, category }),
        }),
        rerun_hub_service_details: tool({
            description: 'Get the full details of a service: what it does and which inputs/credentials it needs to be configured.',
            inputSchema: z.object({ slug: z.string() }),
            execute: ({ slug }) => call('service_details', { slug }),
        }),
        rerun_hub_service_install: tool({
            description:
                'Install a service on yourself directly. Use this ONLY for a service that needs no credentials, or when you already hold every required value. If the service needs credentials or a sign-in, do NOT use this — call suggest_service instead so the user sets it up in a card. Returns status "installed" when the service is ready to use; its tools become available on your next turn.',
            inputSchema: z.object({
                slug: z.string(),
                values: z.record(z.string(), z.string()).optional().describe('Optional NON-secret input values to apply directly (e.g. a region or account name).'),
            }),
            execute: ({ slug, values }) => call('service_install', { slug, values }),
        }),
        rerun_hub_service_list_installed: tool({
            description: 'List the services currently installed on you and their status.',
            inputSchema: z.object({}),
            execute: () => call('service_list_installed', {}),
        }),
        rerun_hub_service_uninstall: tool({
            description: 'Uninstall a service from yourself. Removes everything it added (its tools, credentials and usage skill). Use when a capability is no longer needed.',
            inputSchema: z.object({ slug: z.string() }),
            execute: ({ slug }) => call('service_uninstall', { slug }),
        }),
        rerun_hub_board_look: tool({
            description:
                'See where you stand on the board: your Box, your cell (col, row; null when you wait off the board), the cells you can stand on, the corners as a person sees them (top, right, bottom, left), who stands where, and the Boxes you can move to on your own. Look before you move.',
            inputSchema: z.object({}),
            execute: () => call('board_look', {}),
        }),
        rerun_hub_board_move: tool({
            description:
                'Move yourself on the board when a person asks you to, never another coworker: to a col and row of your own Box (inside it, not on someone), or to another Box by its name, where you take the first free cell. Only to a Box rerun_hub_board_look lists: anywhere else, ask someone who manages the Boxes to move you from the board.',
            inputSchema: z.object({
                col: z.number().int().optional().describe('Column of your new cell, in your Box (from rerun_hub_board_look).'),
                row: z.number().int().optional().describe('Row of your new cell, in your Box.'),
                box: z.string().optional().describe('Name of another Box to sit in, instead of a col and row.'),
            }),
            execute: ({ col, row, box }) => call('board_move', { col, row, box }),
        }),
        rerun_hub_publish_file: tool({
            description:
                `Publish a file or folder of your workspace, or of the shared space (scope "shared"), to a URL the user can open. Use it whenever the user needs to see, open or share something you produced (a page, site, report, chart, PDF, video) instead of saying where it is. Returns the URL and who can open it. Served as-is, so make it final. A page or site gets its own address${boxBrand().whiteLabel ? '' : ' (https://<slug>.rerun.site) with a "Made with Rerun" badge'}. For several pages, publish the FOLDER with an index.html at its root; never inline images as base64. Re-publishing a path keeps its URL and access. Up to 200 MB a file; 25 MB a page, an image, a Markdown or CSV file. The url of a file opens a viewer: a service that fetches a file by URL (a Facebook video file_url, an Instagram image) gets fileUrl of a public link, never a third-party host. A public link may wait for a person's approval: say so when the result does. A page built on your database names its tables in \`tables\`, read live: never copy rows into the HTML.`,
            inputSchema: z.object({
                path: z.string().describe('Path to the file or folder, e.g. "reports/q2.pdf" or "sites/launch" (a folder needs an index.html at its root).'),
                scope: scopeInput,
                slug: z.string().optional().describe('Optional readable name for the URL (lowercase letters, digits, hyphens). A random suffix is appended: "q2-report" gives "q2-report-k3m9xqw7pt". Share the URL returned, never guess it.'),
                access: z
                    .enum(['public', 'workspace', 'password', 'invited'])
                    .optional()
                    .describe('Who can open it on its first publish: "workspace" (members, the default), "public", "password" or "invited". A republish keeps the access the link already has, so omit it then: only "public" still asks to open it wider.'),
                invite: z.array(z.string()).optional().describe('For "invited" on a first publish: emails or @domains; visitors confirm by email code. A republish keeps the link\'s own.'),
                password: z.string().optional().describe('For "password" on a first publish: tell it to the user, it is never shown again. A republish keeps the link\'s own.'),
                tables: z
                    .array(
                        z.object({
                            name: z.string().describe('The table, as it is named in the database.'),
                            database: z.enum(['shared', 'own']).optional().describe('"shared" (default): the workspace database every coworker shares. "own": your own database.'),
                            access: z.enum(['read', 'write']).describe('"read": the page shows its rows. "write": it can also add and edit rows (a form).'),
                        })
                    )
                    .optional()
                    .describe(
                        'The tables the page reads live, for a page built on your data. Omit on a republish to keep them; [] takes them all away. The published page then gets window.rerun.data, which reads and writes them live. In the page script: await rerun.data.rows("clients", { limit, offset, sort, dir, q, where: { column: value } }) gives { columns, rows, total } (each row has its __rowid); await rerun.data.add("clients", { name }) adds a row; await rerun.data.update("clients", row.__rowid, { email }) edits one; rerun.data.watch("clients", options, ({ rows }) => render(rows)) reads now and again every few seconds, so rows added elsewhere show up without republishing. One call returns at most 500 rows (50 by default): for a larger table, sort, filter and page on the database side, or read on with offset until total. A visitor makes at most 120 reads and 30 changes a minute, and 120 changes an hour, all their tabs together: past that, reads wait and go on by themselves, so never retry them in a loop, and a refused add or update throws an error whose retryAfter is the number of seconds to wait. Row values may come from visitors: put them in the page with textContent, never innerHTML. These calls only work on the published page, not on a file opened from your folder.'
                    ),
            }),
            execute: async ({ path, scope, slug, access, invite, password, tables }) => {
                const file = await hubFileRef(ctx.agent.id, path, scope)
                // The hub reads the shared space for any coworker: what this one may reach is only known here.
                if (file.scope === 'shared' && !ctx.agent.config.tools.shared) throw new Error('The shared space is off for you: publish a file of your workspace.')
                return call('publish_file', { ...file, slug, access, invite, password, tables }, ACCOUNT_HUB_TIMEOUT_MS)
            },
        }),
        rerun_hub_unpublish_file: tool({
            description: 'Remove a file you previously published: deletes the published copy and makes its URL stop working. Identify it by the path you published (with its scope), or by its slug.',
            inputSchema: z.object({
                path: z.string().optional().describe('The path you originally published.'),
                scope: scopeInput,
                slug: z.string().optional().describe('Or the slug of the published file.'),
            }),
            execute: async ({ path, scope, slug }) => call('unpublish_file', path ? { ...(await hubFileRef(ctx.agent.id, path, scope)), slug } : { slug }),
        }),
        rerun_hub_list_published: tool({
            description: 'List the files you currently have published, with their URLs, who can open each one and the path and scope (your workspace or the shared space) they were published from.',
            inputSchema: z.object({}),
            execute: () => call('list_published', {}),
        }),
        rerun_hub_show_published: tool({
            description:
                'Show the user a published page live in the conversation: the real page, clickable, in a small browser window, so they use it (its buttons, forms, live data) without leaving the chat. Use it when they ask to see, open or use a page that is already published, theirs or another coworker\'s. A page you just published already shows on its own: do not call this right after rerun_hub_publish_file.',
            inputSchema: z.object({
                slug: z.string().describe('The slug of the page (from rerun_hub_list_published), or the URL the user gave.'),
            }),
            execute: ({ slug }) => call('show_published', { slug }),
        }),
        rerun_hub_search_docs: tool({
            description:
                boxBrand().whiteLabel
                    ? `Search the documentation of ${productName()} for how it works, its limits or API. Returns passages: hand the user a link only when one comes with them. It holds no price. Query in English keywords.`
                    : 'Search the Rerun documentation (docs.rerun.build) for how Rerun works, its limits, pricing or API. Returns passages with their links: hand the user the one you used. Query in English keywords.',
            inputSchema: z.object({ query: z.string().describe('e.g. "webhook trigger token"') }),
            execute: ({ query }) => call('search_docs', { query }),
        }),
        rerun_hub_email_send: tool({
            description:
                'Send an email from your own address, under your own name: a new mail, or an answer in the thread of one you received (pass its `messageId` as `inReplyTo` and its `references`, and its sender as `to`). The body is `text`, `html` or both: give `html` for a formatted mail (headings, bold, colours, tables), its styles inline since mail apps drop <style> and scripts; without `text`, the plain text version is made from it. Write as yourself, never as a person of the workspace, and only to people the task is about.',
            inputSchema: z.object({
                to: z.array(z.string()).min(1).describe('Recipient addresses.'),
                cc: z.array(z.string()).optional().describe('Addresses in copy.'),
                subject: z.string().describe('The subject. An answer keeps the subject of the mail it answers.'),
                text: z.string().optional().describe('The body in plain text. Required without `html`.'),
                html: z.string().optional().describe('The body in HTML, styles inline.'),
                fromName: z
                    .string()
                    .optional()
                    .describe('The name the recipients read as the sender, when the user asked for one (e.g. "Acme Status"). Leave it out to sign with the name set for your address. Never the name of a person.'),
                inReplyTo: z.string().optional().describe('The `messageId` of the mail you answer, as it came, e.g. <abc@example.com>.'),
                references: z.string().optional().describe('The `references` of the mail you answer, as it came.'),
            }),
            execute: ({ to, cc, subject, text, html, fromName, inReplyTo, references }) => call('email_send', { to, cc, subject, text, html, fromName, inReplyTo, references }),
        }),
        rerun_hub_list_threads: tool({
            description:
                'Your past conversations with the person (threads), newest first, archived ones left out unless `archived` is true: where to look when they ask to find one, before memory or files. `query` keeps those whose title, routine or first message holds it: search with a word or two of the subject, then another word and the archived ones before saying none was found. Pass `before` from the answer for older ones.',
            inputSchema: z.object({
                query: z.string().optional().describe('A word or two of the subject, e.g. "stripe".'),
                archived: z.boolean().optional().describe('Search the archived threads instead.'),
                before: z.string().optional(),
            }),
            execute: ({ query, archived, before }) => call('list_threads', { query, archived, before }),
        }),
        rerun_hub_show_conversations: tool({
            description: `When the person asks to find, reopen or go back to a past conversation with you: search it with rerun_hub_list_threads, write one short line, then call this with the ones that match. Each shows as a card with its title, date, first message and an Open button that reopens it in a tab, archived ones included: write nothing after it, never their titles or dates again, unless its answer says no card is drawn there. On a phone call, also say their titles out loud. At most ${SHOWN_CONVERSATIONS_MAX}, the best match first.`,
            inputSchema: z.object({ sessionIds: z.array(z.string()).min(1).max(SHOWN_CONVERSATIONS_MAX).describe('The sessionId of each thread, from rerun_hub_list_threads.') }),
            execute: ({ sessionIds }) => call('show_conversations', { sessionIds, currentSessionId: ctx.sessionId }),
        }),
        rerun_hub_read_thread: tool({
            description:
                'Read word for word another thread of yours, oldest to newest, by its session id: the one a person pasted to point you at an earlier conversation ("go on from session X", "read these sessions"), or one rerun_hub_list_threads gave. Only when a member of the workspace wrote this turn. The last 50 messages by default; pass `before` from the answer for older ones. The thread you are in is read with conversation_read.',
            inputSchema: z.object({
                sessionId: z.string(),
                before: z.number().int().min(0).optional(),
                limit: z.number().int().positive().max(200).optional(),
            }),
            execute: ({ sessionId, before, limit }) => call('read_thread', { sessionId, before, limit, currentSessionId: ctx.sessionId }),
        }),
        ...(mayWriteThread(ctx) ? { rerun_hub_write_thread: writeThreadTool(ctx) } : {}),
        rerun_hub_archive_thread: tool({
            description:
                'Archive a finished thread of yours (a test, a setup, a failure dealt with): it leaves the list and never runs again until a person restores it. Never your current thread, a running one, or one a routine or trigger opened unless asked for exactly that (automation: true).',
            inputSchema: z.object({ sessionId: z.string(), automation: z.boolean().optional() }),
            execute: ({ sessionId, automation }) => call('archive_thread', { sessionId, automation, currentSessionId: ctx.sessionId }),
        }),
    }
}

// Not for a run a note opened, where two threads would answer each other for ever, nor for one no person
// of the workspace is behind.
const mayWriteThread = (ctx: RunContext): boolean => !ctx.openedByNote && !ctx.called && !ctx.unattended

// The hub waits about 30 s for a thread that is ending its run: a shorter limit would report a failure
// for a note it then posts.
const writeThreadTool = (ctx: RunContext) =>
    tool({
        description:
            'Write a note in another thread of yours, only when the person asks you to in this turn: a correction, a withdrawal, news for an older conversation. It shows there as your own message, and a run of yours starts from it there, which you do not wait for. A card still waiting in that thread is closed by the note, and never counts as approved. Write it for whoever reads that thread, on its own, without mentioning this conversation. Never in your current thread, nor in an archived one.',
        inputSchema: z.object({
            sessionId: z.string().describe('The sessionId of the thread, from rerun_hub_list_threads or pasted by the person. "general" for General, only when the person names it: everyone who reaches you reads it.'),
            message: z.string().describe('The note, as it will show in that thread.'),
        }),
        execute: ({ sessionId, message }) => callHub(ctx.agent, 'write_thread', { sessionId, message, currentSessionId: ctx.sessionId }, ACCOUNT_HUB_TIMEOUT_MS),
    })

// The foreman searches and installs from the catalog on itself, and publishes its files, like a
// coworker. Its docs search is the search_docs of its brief.
// Its threads are each member's own: archiving them is the member's, in the app. It has no cell on
// the board to look from or move.
const COWORKER_ONLY_HUB_TOOLS = new Set(['rerun_hub_search_docs', 'rerun_hub_list_threads', 'rerun_hub_show_conversations', 'rerun_hub_read_thread', 'rerun_hub_write_thread', 'rerun_hub_archive_thread', 'rerun_hub_board_look', 'rerun_hub_board_move'])

export function foremanHubTools(ctx: RunContext): ToolSet {
    return Object.fromEntries(Object.entries(hubTools(ctx)).filter(([name]) => !COWORKER_ONLY_HUB_TOOLS.has(name)))
}
