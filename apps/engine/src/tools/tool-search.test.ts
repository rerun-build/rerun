import { createOpenAI } from '@ai-sdk/openai'
import { asSchema, generateText, tool } from 'ai'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { TOOL_CALL_TOOL, TOOL_SEARCH_TOOL, type McpReach, bridgedToolCallTool, checkingItsArguments, heldGroup, heldToolOf, heldToolsOf, toolCallTool, toolSearchTool, toolWire, toolsOnDemandNote } from './tool-search.js'

const built = (description: string, shape: Record<string, z.ZodType> = {}) => tool({ description, inputSchema: z.object(shape), execute: async () => 'ok' })
const groups = [
    heldGroup('trigger', 'Expose public webhook URLs that start a run.', {
        trigger_create: built('Create a webhook trigger.', { slug: z.string(), body: z.string() }),
        trigger_delete: built('Delete a webhook trigger.', { slug: z.string() }),
        trigger_rotate_token: built('Give a trigger a new secret token.', { slug: z.string() }),
    }),
    heldGroup('schedule', 'Plan recurring or one-shot tasks.', {
        schedule_create: built('Create a recurring task from a cron expression.', { cron: z.string() }),
        schedule_list: built('List the scheduled tasks.'),
    }),
]

const search = (input: Record<string, unknown>) => toolSearchTool(groups)[TOOL_SEARCH_TOOL].execute!(input, { toolCallId: 'c', messages: [] }) as Promise<Record<string, any>>
const HELD_LINEAR: McpReach = { tools: [{ name: 'linear_list_issues', server: 'linear', tool: 'list_issues' }], held: true }
// The server of RER-1443: a small one, whose tools are in the list.
const REPLIENT = 'replient-community-manager-nur-kommentar-lesen'
const LISTED_MCP: McpReach = {
    tools: [
        { name: `${REPLIENT}_get_account`, server: REPLIENT, tool: 'get_account' },
        { name: `${REPLIENT}_list_comments`, server: REPLIENT, tool: 'list_comments' },
        { name: 'notion_get_account', server: 'notion', tool: 'get_account' },
    ],
    held: false,
}

describe('heldGroup', () => {
    it('keeps for each tool the description and the input schema the model would have been sent', () => {
        expect(groups[0].tools[0]).toMatchObject({ name: 'trigger_create', description: 'Create a webhook trigger.', inputSchema: { type: 'object', properties: { slug: { type: 'string' }, body: { type: 'string' } }, required: ['slug', 'body'] } })
        expect(heldToolsOf(groups).map(held => held.name)).toEqual(['trigger_create', 'trigger_delete', 'trigger_rotate_token', 'schedule_create', 'schedule_list'])
    })

    it('hands the wire the names its call tool runs', () => {
        expect(toolWire(groups)).toEqual({ callTool: TOOL_CALL_TOOL, names: ['trigger_create', 'trigger_delete', 'trigger_rotate_token', 'schedule_create', 'schedule_list'] })
    })
})

describe('tool_search', () => {
    it('gives the schema of each tool named, several at once', async () => {
        const found = await search({ query: 'trigger_create trigger_rotate_token' })
        expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['trigger_create', 'trigger_rotate_token'])
        expect(found.tools[0].inputSchema.properties).toHaveProperty('slug')
        expect(found.total).toBe(2)
    })

    it('finds a tool from words of what it does', async () => {
        expect((await search({ query: 'recurring task' })).tools[0].name).toBe('schedule_create')
        expect((await search({ query: 'new token' })).tools[0].name).toBe('trigger_rotate_token')
    })

    it('searches one group when it is named, whatever its case', async () => {
        expect((await search({ query: 'create', group: 'Schedule' })).tools.map((t: { name: string }) => t.name)).toEqual(['schedule_create'])
    })

    it('lists the groups and the names of their tools when asked nothing', async () => {
        const listed = await search({})
        expect(listed.groups).toEqual([
            { group: 'trigger', about: 'Expose public webhook URLs that start a run.', tools: ['trigger_create', 'trigger_delete', 'trigger_rotate_token'] },
            { group: 'schedule', about: 'Plan recurring or one-shot tasks.', tools: ['schedule_create', 'schedule_list'] },
        ])
        expect(listed.note).toContain(TOOL_SEARCH_TOOL)
    })

    it('gives the tools of a group asked for alone, with their schemas', async () => {
        const found = await search({ group: 'schedule' })
        expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['schedule_create', 'schedule_list'])
        expect(found.tools[0].inputSchema.properties).toHaveProperty('cron')
    })

    it('names the tools there are when nothing matches or the group does not exist', async () => {
        expect(await search({ query: 'invoice' })).toMatchObject({ tools: [], note: expect.stringContaining('trigger (trigger_create, trigger_delete, trigger_rotate_token); schedule (schedule_create, schedule_list)') })
        expect(await search({ query: 'create', group: 'vault' })).toMatchObject({ tools: [], note: expect.stringContaining('No group is named "vault"') })
    })

    it('names the tools the limit cut, so that none is taken for missing', async () => {
        const found = await search({ query: 'trigger token', group: 'trigger', limit: 2 })
        expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['trigger_rotate_token', 'trigger_create'])
        expect(found).toMatchObject({ total: 3, note: expect.stringContaining('Also match, not shown: trigger_delete.') })
    })

    it('takes the name of a group as a query for its tools', async () => {
        const found = await search({ query: 'Trigger', limit: 2 })
        expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['trigger_create', 'trigger_delete'])
        expect(found.note).toContain('trigger_rotate_token')
        expect((await search({ query: 'schedule' })).tools.map((t: { name: string }) => t.name)).toEqual(['schedule_create', 'schedule_list'])
    })

    // A CLI may leave a tool of the list out of the one its model sees (RER-1496).
    describe('on the bridge of a CLI', () => {
        const listed = { call_agent: built('Send a message to another coworker.', { agent: z.string(), message: z.string() }) }
        const bridgedSearch = (input: Record<string, unknown>, mcp?: McpReach) =>
            toolSearchTool(groups, undefined, mcp, name => (name in listed ? heldToolOf(name, listed[name as keyof typeof listed]) : undefined))[TOOL_SEARCH_TOOL].execute!(input, { toolCallId: 'c', messages: [] }) as Promise<{ tools: { name: string; inputSchema: unknown }[]; note?: string }>

        it('gives the schema of a tool of the list asked for by its name, under the name the CLI gives it too', async () => {
            for (const query of ['call_agent', 'mcp_rerun_call_agent', 'mcp__rerun__call_agent']) {
                const found = await bridgedSearch({ query })
                expect(found.tools.map((t: { name: string }) => t.name), query).toEqual(['call_agent'])
                expect(found.tools[0].inputSchema).toMatchObject({ required: ['agent', 'message'] })
                expect(found.note).toContain(`run it with ${TOOL_CALL_TOOL}`)
            }
        })

        it('gives it beside the tools held back asked for in the same search', async () => {
            const found = await bridgedSearch({ query: 'call_agent trigger_create' })
            expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['call_agent', 'trigger_create'])
        })

        it('keeps the rest of the answer when the query also names what it cannot find', async () => {
            const found = await bridgedSearch({ query: 'call_agent xylophone' })
            expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['call_agent'])
            expect(found.note).toContain('No tool matches these words')
        })

        it('keeps the tool of the list beside the MCP tools the query names', async () => {
            const mcp: McpReach = { tools: [{ name: 'gmail_send_email', server: 'gmail', tool: 'send_email' }], held: true }
            const found = await bridgedSearch({ query: 'call_agent gmail_send_email' }, mcp)
            expect(found.tools.map((t: { name: string }) => t.name)).toEqual(['call_agent'])
            expect(found.note).toContain(`run it with ${TOOL_CALL_TOOL}`)
            expect(found.note).toContain('gmail_send_email')
        })

        it('ranks no tool of the list by the words of a query', async () => {
            expect((await bridgedSearch({ query: 'message another coworker' })).tools.map((t: { name: string }) => t.name)).not.toContain('call_agent')
        })
    })
})

describe('tool_call', () => {
    const callTool = toolCallTool(
        name => name === 'fs_read',
        HELD_LINEAR,
        name => (name === 'shell_exec' ? 'shell' : null),
    )[TOOL_CALL_TOOL]
    const call = (asked: string) => callTool.execute!({ tool: asked }, { toolCallId: 'c', messages: [] }) as Promise<{ error: string }>

    // The names ride in tools_on_demand: an enum here was paid on every step.
    it('leaves the names of the tools it runs out of its schema', () => {
        expect((asSchema(callTool.inputSchema).jsonSchema as { properties: { tool: { enum?: string[] } } }).properties.tool.enum).toBeUndefined()
    })

    it('says a tool of the list is called directly', async () => {
        expect((await call('fs_read')).error).toContain('"fs_read" is in your tool list: call it directly')
    })

    it('sends a tool of the MCP servers held back to mcp_call', async () => {
        const { error } = await call('linear_list_issues')
        expect(error).toContain('"linear_list_issues" is a tool of your MCP servers: run it with mcp_call')
        expect(error).not.toContain('is in your tool list')
    })

    it('says a name that is no tool ran nothing, and how to list the tools', async () => {
        const { error } = await call('trigger_explode')
        expect(error).toContain('None of your tools is named "trigger_explode". Nothing was run.')
        expect(error).toContain(TOOL_SEARCH_TOOL)
    })

    it('says a tool of a family a person switched off is switched off, and where to turn it back on', async () => {
        const { error } = await call('shell_exec')
        expect(error).toContain('"shell_exec" belongs to shell, a capability a person switched off for you. Nothing was run.')
        expect(error).toContain('switch it back on in your Capabilities')
        expect(error).not.toContain('None of your tools')
    })
})

// RER-1443: a small model took an MCP server for a group, then went round in circles until it gave up.
describe('an MCP server asked for through tool_search and tool_call', () => {
    const options = { toolCallId: 'c', messages: [] }
    const searchWith = (mcp: McpReach, input: Record<string, unknown>) => toolSearchTool(groups, undefined, mcp)[TOOL_SEARCH_TOOL].execute!(input, options) as Promise<{ tools: { name: string }[]; note: string }>
    const callWith = (mcp: McpReach, asked: string) => toolCallTool(name => mcp.tools.some(ref => ref.name === name && !mcp.held), mcp)[TOOL_CALL_TOOL].execute!({ tool: asked }, options) as Promise<{ error: string }>

    it('gives the exact names of the tools of a server asked for as a group, to call directly', async () => {
        const found = await searchWith(LISTED_MCP, { query: 'get_account list_comments', group: REPLIENT })
        expect(found.tools).toEqual([])
        expect(found.note).toContain(`"${REPLIENT}" is one of your MCP servers, not a group of tool_search.`)
        expect(found.note).toContain('already in your tool list: call each one directly')
        expect(found.note).toContain(`${REPLIENT}_get_account, ${REPLIENT}_list_comments.`)
        expect(found.note).not.toContain('notion_get_account')
    })

    it('takes the start of a server name as a group, and its whole name as a query', async () => {
        expect((await searchWith(LISTED_MCP, { query: 'get_account', group: 'replient' })).note).toContain(`"${REPLIENT}" is one of your MCP servers`)
        expect((await searchWith(LISTED_MCP, { query: REPLIENT })).note).toContain(`${REPLIENT}_get_account, ${REPLIENT}_list_comments.`)
        expect((await searchWith(LISTED_MCP, { query: 'replient' })).note).not.toContain('is one of your MCP servers')
    })

    it('points tools named in the query, by any of their names, to the names to call', async () => {
        const full = await searchWith(LISTED_MCP, { query: `${REPLIENT}_get_account ${REPLIENT}_list_comments`, group: '' })
        expect(full).toMatchObject({ tools: [], note: expect.stringContaining(`Their exact names: ${REPLIENT}_get_account, ${REPLIENT}_list_comments.`) })
        expect((await searchWith(LISTED_MCP, { query: 'list_comments' })).note).toContain(`${REPLIENT}_list_comments`)
        expect((await searchWith(LISTED_MCP, { query: 'get_account' })).note).toContain(`your MCP servers "${REPLIENT}", "notion"`)
        const mixed = await searchWith(LISTED_MCP, { query: 'schedule_list list_comments' })
        expect(mixed.tools.map((t: { name: string }) => t.name)).toContain('schedule_list')
        expect(mixed.note).toContain(`${REPLIENT}_list_comments`)
    })

    it('still ranks the tools held back for words, one of which is the short name of an MCP tool', async () => {
        const WORDY_MCP: McpReach = {
            tools: [
                { name: 'web_create', server: 'web', tool: 'create' },
                { name: 'web_fetch', server: 'web', tool: 'fetch' },
            ],
            held: false,
        }
        const ranked = await searchWith(WORDY_MCP, { query: 'create webhook' })
        expect(ranked.tools.map(t => t.name)).toContain('trigger_create')
        expect(ranked.note).toContain('Their exact names: web_create.')
        const nothing = await searchWith(WORDY_MCP, { query: 'fetch invoice' })
        expect(nothing.tools).toEqual([])
        expect(nothing.note).toContain('No tool matches these words.')
        expect(nothing.note).toContain('Their exact names: web_fetch.')
    })

    it('reads MCP names quoted, in backticks, as a JSON array or in another case', async () => {
        for (const query of ['"get_account"', '["get_account"]', 'GET_ACCOUNT']) {
            expect((await searchWith(LISTED_MCP, { query })).note).toContain(`Their exact names: ${REPLIENT}_get_account, notion_get_account.`)
        }
        expect((await searchWith(LISTED_MCP, { query: `\`${REPLIENT}_list_comments\`` })).note).toContain(`Their exact names: ${REPLIENT}_list_comments.`)
        const mixed = await searchWith(LISTED_MCP, { query: 'Schedule_List list_comments' })
        expect(mixed.tools.map(t => t.name)).toContain('schedule_list')
        expect(mixed.note).toContain(`${REPLIENT}_list_comments`)
    })

    it('sends a server held back to mcp_search and mcp_call', async () => {
        const held = { ...LISTED_MCP, held: true }
        const found = await searchWith(held, { group: REPLIENT })
        expect(found.note).toContain('not in your tool list: get their input schema with mcp_search and run them with mcp_call')
        expect(found.note).toContain(`${REPLIENT}_get_account`)
    })

    it('names the MCP servers when a group does not exist or nothing matches', async () => {
        expect((await searchWith(LISTED_MCP, { group: 'vault' })).note).toContain(`No group is named "vault". Your groups and their tools: trigger`)
        expect((await searchWith(LISTED_MCP, { group: 'vault' })).note).toContain(`Your MCP servers ("${REPLIENT}", "notion") are not searched here: their tools are already in your tool list`)
        expect((await searchWith(LISTED_MCP, { query: 'invoice' })).note).toContain('Your MCP servers')
        expect((await searchWith(LISTED_MCP, {})).note).toContain('Your MCP servers')
        expect((await search({ group: 'vault' })).note).not.toContain('MCP')
    })

    it('tells a call of a tool of the list through tool_call which server it is from, and to call it itself', async () => {
        const { error } = await callWith(LISTED_MCP, `${REPLIENT}_get_account`)
        expect(error).toContain(`"${REPLIENT}_get_account" is the tool get_account of your MCP server "${REPLIENT}", and it is in your tool list as a tool of its own: call ${REPLIENT}_get_account itself`)
        expect(error).toContain('Nothing was run.')
    })

    it('gives the name to call for a tool named as its server or a CLI names it', async () => {
        const short = (await callWith(LISTED_MCP, 'list_comments')).error
        expect(short).toContain('"list_comments" is not the name to call.')
        expect(short).toContain(`Their exact names: ${REPLIENT}_list_comments.`)
        expect((await callWith(LISTED_MCP, `mcp__${REPLIENT}__list_comments`)).error).toContain(`Their exact names: ${REPLIENT}_list_comments.`)
        expect((await callWith(LISTED_MCP, 'get_account')).error).toContain(`${REPLIENT}_get_account, notion_get_account`)
        const held = (await callWith({ ...LISTED_MCP, held: true }, 'list_comments')).error
        expect(held).toContain(`run them with mcp_call, by these exact names: ${REPLIENT}_list_comments.`)
        expect((await callWith({ ...LISTED_MCP, held: true }, `${REPLIENT}_list_comments`)).error).toContain('is a tool of your MCP servers: run it with mcp_call')
    })
})

// RER-1473: on the Claude subscription the MCP tools wait behind the CLI's own ToolSearch, which
// tool_search and tool_call never reach. Asked through them, Haiku gave up on Shopify and Gmail.
describe('an MCP tool of a run whose CLI holds them behind its own search', () => {
    const CLAUDE_MCP: McpReach = { tools: [], held: false, cliSearch: { tool: 'ToolSearch', servers: ['shopify', 'gmail'] } }
    const options = { toolCallId: 'c', messages: [] }
    const searchWith = (input: Record<string, unknown>) => toolSearchTool(groups, undefined, CLAUDE_MCP)[TOOL_SEARCH_TOOL].execute!(input, options) as Promise<{ tools: { name: string }[]; note: string }>
    const callOnBridge = async (asked: string) => ((await bridgedToolCallTool(() => undefined, () => false, undefined, undefined, CLAUDE_MCP)[TOOL_CALL_TOOL].execute!({ tool: asked, arguments: { name: '#27733' } }, options)) as { error: string }).error

    it('reads a query written the way ToolSearch takes it', async () => {
        expect((await search({ query: 'select:trigger_create,trigger_delete' })).tools.map((t: { name: string }) => t.name)).toEqual(['trigger_create', 'trigger_delete'])
    })

    it('sends the tools a search names to ToolSearch, with the select to give it', async () => {
        const found = await searchWith({ query: 'select:mcp__shopify__get_order_by_name,mcp__shopify__search_orders' })
        expect(found.tools).toEqual([])
        expect(found.note).toContain('They are tools of your MCP server "shopify", which wait behind ToolSearch, not behind tool_search')
        expect(found.note).toContain('call ToolSearch with "select:mcp__shopify__get_order_by_name,mcp__shopify__search_orders" to load them, then call each one directly')
    })

    it('sends a server asked for as a group or as the query to ToolSearch', async () => {
        for (const input of [{ group: 'shopify' }, { query: 'search_orders', group: 'shopify' }, { query: 'shopify' }]) {
            const found = await searchWith(input)
            expect(found.tools).toEqual([])
            expect(found.note).toContain('"shopify" is one of your MCP servers, not a group of tool_search.')
            expect(found.note).toContain('Its tools are named mcp__shopify__<tool> and wait behind ToolSearch')
        }
    })

    it('still ranks its own tools, and points the MCP tools and servers among the words to ToolSearch', async () => {
        const mixed = await searchWith({ query: 'schedule_list mcp__gmail__GMAIL_FETCH_EMAILS' })
        expect(mixed.tools.map(t => t.name)).toContain('schedule_list')
        expect(mixed.note).toContain('call ToolSearch with "select:mcp__gmail__GMAIL_FETCH_EMAILS"')
        for (const query of ['gmail fetch emails', 'search_orders get_order_by_name', 'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID']) {
            expect((await searchWith({ query })).note).toContain('Your MCP servers ("shopify", "gmail") are not searched here: load their tools with ToolSearch')
        }
        expect((await searchWith({ query: 'trigger_create trigger_delete' })).note ?? '').not.toContain('ToolSearch')
    })

    it('names ToolSearch when nothing matches or the groups are listed', async () => {
        expect((await searchWith({ query: 'invoice' })).note).toContain('Your MCP servers ("shopify", "gmail") are not searched here: load their tools with ToolSearch')
        expect((await searchWith({})).note).toContain('load their tools with ToolSearch')
    })

    it('tells tool_call on the bridge to load an MCP tool with ToolSearch, then call it directly', async () => {
        const error = await callOnBridge('mcp__shopify__get_order_by_name')
        expect(error).toContain('"mcp__shopify__get_order_by_name" is a tool of your MCP server "shopify", not one tool_call runs')
        expect(error).toContain('load it with ToolSearch ("select:mcp__shopify__get_order_by_name"), then call mcp__shopify__get_order_by_name directly. Nothing was run.')
        expect(error).toContain('ToolSearch is the CLI\'s own tool: call it by that name alone, never as mcp__rerun__ToolSearch.')
        expect(error).not.toContain('None of your tools')
    })

    it('keeps a name of no server of the run for no tool, and names the servers ToolSearch reaches', async () => {
        for (const asked of ['mcp__stripe__list_charges', 'GMAIL_FETCH_EMAILS']) {
            const error = await callOnBridge(asked)
            expect(error).toContain(`None of your tools is named "${asked}". Nothing was run.`)
            expect(error).toContain('Your MCP servers ("shopify", "gmail") are not searched here: load their tools with ToolSearch')
        }
    })
})

describe('tool_call on the bridge of a CLI', () => {
    const ran: unknown[] = []
    const held = {
        trigger_create: checkingItsArguments(
            'trigger_create',
            tool({
                description: 'Create a webhook trigger.',
                inputSchema: z.object({ slug: z.string(), note: z.string().optional() }),
                execute: async input => {
                    ran.push(input)
                    return { created: input.slug }
                },
            }),
        ),
        // A card is held back as it is: its arguments are only checked on the way to it.
        request_spend: tool({
            description: 'Ask the user to approve a spend.',
            inputSchema: z.object({ purpose: z.string() }),
            execute: async input => {
                ran.push(input)
                return { status: 'delivered' }
            },
        }),
    }
    const bridged = bridgedToolCallTool(
        name => held[name as keyof typeof held],
        name => name === 'fs_read',
        name => (name === 'shell_exec' ? 'shell' : null),
    )[TOOL_CALL_TOOL]
    const call = (input: { tool: string; arguments?: Record<string, unknown> }) => bridged.execute!(input, { toolCallId: 'c', messages: [] }) as Promise<Record<string, unknown>>

    it('runs the tool it names with its arguments, under the name a CLI gives it too', async () => {
        expect(await call({ tool: 'trigger_create', arguments: { slug: 'stripe' } })).toEqual({ created: 'stripe' })
        expect(await call({ tool: 'mcp__rerun__trigger_create', arguments: { slug: 'paypal' } })).toEqual({ created: 'paypal' })
        expect(ran).toEqual([{ slug: 'stripe' }, { slug: 'paypal' }])
    })

    it('runs nothing with arguments the tool does not take, and hands back its input schema', async () => {
        ran.length = 0
        const refused = await call({ tool: 'trigger_create', arguments: { name: 'stripe' } })
        expect(refused.error).toContain('These arguments do not fit trigger_create')
        expect(refused.inputSchema).toMatchObject({ type: 'object', required: ['slug'] })
        expect(ran).toEqual([])
    })

    // Thrown, the call reaches the conversation as a refused one, which never leaves a card pending.
    it('shows no card for arguments the card does not take', async () => {
        ran.length = 0
        await expect(call({ tool: 'request_spend', arguments: { purpose: 12 } })).rejects.toThrow('These arguments do not fit request_spend')
        expect(ran).toEqual([])
        expect(await call({ tool: 'request_spend', arguments: { purpose: 'Find 40 emails' } })).toEqual({ status: 'delivered' })
    })

    it('tells a name that is no tool from a tool of the list', async () => {
        expect((await call({ tool: 'trigger_explode' })).error).toContain('None of your tools is named "trigger_explode"')
        expect((await call({ tool: 'mcp__rerun__fs_read' })).error).toContain('is in your tool list: call it directly')
    })

    it('says a tool of a switched-off family is switched off, under the name a CLI gives it too', async () => {
        expect((await call({ tool: 'mcp__rerun__shell_exec' })).error).toContain('"mcp__rerun__shell_exec" belongs to shell, a capability a person switched off for you')
    })
})

describe('a tool held back', () => {
    const ran: unknown[] = []
    const held = checkingItsArguments(
        'trigger_create',
        tool({
            description: 'Create a webhook trigger.',
            inputSchema: z.object({ slug: z.string(), note: z.string().optional(), retries: z.array(z.object({ afterMinutes: z.number() })).optional() }),
            execute: async input => {
                ran.push(input)
                return 'created'
            },
        }),
    )
    const run = (input: unknown) => held.execute!(input as never, { toolCallId: 'c', messages: [] }) as Promise<any>

    it('runs with the arguments it takes, an optional one sent as null left out', async () => {
        expect(await run({ slug: 'stripe' })).toBe('created')
        expect(await run({ slug: 'paypal', note: null })).toBe('created')
        expect(ran).toEqual([{ slug: 'stripe' }, { slug: 'paypal' }])
    })

    it('runs with its numbers when the model wrote them as text, next to a null or not', async () => {
        ran.length = 0
        expect(await run({ slug: '2026', retries: [{ afterMinutes: '5' }] })).toBe('created')
        expect(await run({ slug: 'paypal', note: null, retries: [{ afterMinutes: '10' }] })).toBe('created')
        expect(ran).toEqual([{ slug: '2026', retries: [{ afterMinutes: 5 }] }, { slug: 'paypal', retries: [{ afterMinutes: 10 }] }])
    })

    it('still refuses a text that is no number', async () => {
        ran.length = 0
        const refused = await run({ slug: 'stripe', retries: [{ afterMinutes: 'soon' }] })
        expect(refused.error).toContain('These arguments do not fit trigger_create')
        expect(refused.inputSchema).toMatchObject({ required: ['slug'] })
        expect(ran).toEqual([])
    })

    it('refuses the arguments it does not take with its input schema, so the next call is right', async () => {
        ran.length = 0
        const refused = await run({ name: 'stripe' })
        expect(refused.error).toContain('These arguments do not fit trigger_create')
        expect(refused.error).toContain('Nothing was run.')
        expect(refused.inputSchema).toMatchObject({ type: 'object', required: ['slug'], properties: { slug: { type: 'string' } } })
        expect(ran).toEqual([])
    })

    it('keeps the description and the schema a search hands the model', () => {
        expect(held.description).toBe('Create a webhook trigger.')
        expect(asSchema(held.inputSchema).jsonSchema).toMatchObject({ type: 'object', required: ['slug'] })
    })
})

describe('toolsOnDemandNote', () => {
    it('names every group, what it is for and its tools, and how to run one', () => {
        const note = toolsOnDemandNote(groups)
        expect(note).toContain('- trigger: Expose public webhook URLs that start a run. Tools: trigger_create, trigger_delete, trigger_rotate_token.')
        expect(note).toContain('- schedule: Plan recurring or one-shot tasks. Tools: schedule_create, schedule_list.')
        expect(note).toContain(`call ${TOOL_SEARCH_TOOL} with its name`)
        expect(note).toContain(`run it with ${TOOL_CALL_TOOL}`)
        expect(note).toContain('Never tell the user you cannot do what one of them does')
    })

    it('says nothing when no tool is held back', () => {
        expect(toolsOnDemandNote([])).toBe('')
    })
})

// OpenAI has a native tool of the same name: a Responses provider must still be sent our call and its
// result as a plain function call, or it refuses every later step of the conversation (RER-687).
describe('a tool_search in the history of a Responses provider', () => {
    async function requestAfter(output: Record<string, unknown>, store: boolean) {
        let body: { input: { type: string; call_id?: string }[] } | undefined
        const openai = createOpenAI({
            apiKey: 'test',
            fetch: async (_url, init) => {
                body = JSON.parse(String(init?.body))
                return new Response(JSON.stringify({ error: { message: 'stop here', type: 'invalid_request_error' } }), { status: 400, headers: { 'content-type': 'application/json' } })
            },
        })
        await generateText({
            model: openai.responses('gpt-6.2-sol'),
            providerOptions: { openai: { store } },
            maxRetries: 0,
            tools: toolSearchTool(groups),
            messages: [
                { role: 'user', content: 'Create a webhook trigger.' },
                { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'call_1', toolName: TOOL_SEARCH_TOOL, input: { query: 'trigger_create' } }] },
                { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'call_1', toolName: TOOL_SEARCH_TOOL, output: { type: 'json', value: output as never } }] },
            ],
        }).catch(() => {})
        return body
    }

    for (const store of [true, false]) {
        it(`sends a search with results as a function call output (store: ${store})`, async () => {
            const body = await requestAfter(await search({ query: 'trigger_create' }), store)
            expect(body).toBeDefined()
            expect(JSON.stringify(body)).not.toMatch(/tool_search_(call|output)/)
            expect(body?.input).toContainEqual(expect.objectContaining({ type: 'function_call_output', call_id: 'call_1' }))
        })

        it(`sends a listing of the groups, which has no tools field, as a function call output (store: ${store})`, async () => {
            const body = await requestAfter(await search({}), store)
            expect(body).toBeDefined()
            expect(JSON.stringify(body)).not.toMatch(/tool_search_(call|output)/)
            expect(body?.input).toContainEqual(expect.objectContaining({ type: 'function_call_output', call_id: 'call_1' }))
        })
    }
})

// The box's journal is the only place a tool the model could not reach shows: a search, a name that
// is no tool, arguments refused.
describe('the journal of the tools held back', () => {
    const recorder = () => {
        const lines: { level: 'info' | 'warn'; fields: Record<string, unknown>; message: string }[] = []
        const logger = { info: (fields: object, message: string) => void lines.push({ level: 'info', fields: fields as Record<string, unknown>, message }), warn: (fields: object, message: string) => void lines.push({ level: 'warn', fields: fields as Record<string, unknown>, message }) }
        return { lines, log: { logger, agent: 'foreman' } as never }
    }
    const options = { toolCallId: 'c', messages: [] }

    it('writes each search with what it found', async () => {
        const { lines, log } = recorder()
        await toolSearchTool(groups, log)[TOOL_SEARCH_TOOL].execute!({ query: 'trigger_create' }, options)
        await toolSearchTool(groups, log)[TOOL_SEARCH_TOOL].execute!({ group: 'nothing' }, options)
        expect(lines).toEqual([
            { level: 'info', fields: { agent: 'foreman', query: 'trigger_create', group: undefined, found: ['trigger_create'], total: 1 }, message: 'held tool search' },
            { level: 'info', fields: { agent: 'foreman', query: undefined, group: 'nothing', found: [], total: 0 }, message: 'held tool search' },
        ])
    })

    it('writes the MCP tools a search pointed to', async () => {
        const { lines, log } = recorder()
        await toolSearchTool(groups, log, LISTED_MCP)[TOOL_SEARCH_TOOL].execute!({ group: REPLIENT }, options)
        expect(lines[0]?.fields).toMatchObject({ group: REPLIENT, found: [], mcpTools: [`${REPLIENT}_get_account`, `${REPLIENT}_list_comments`], mcpToolsTotal: 2 })
    })

    it('writes the first 30 names of a large server, and how many it has', async () => {
        const { lines, log } = recorder()
        const large: McpReach = { tools: Array.from({ length: 40 }, (_, i) => ({ name: `big_tool_${i}`, server: 'big', tool: `tool_${i}` })), held: true }
        await toolSearchTool(groups, log, large)[TOOL_SEARCH_TOOL].execute!({ group: 'big' }, options)
        expect(lines[0]?.fields.mcpTools).toHaveLength(30)
        expect(lines[0]?.fields.mcpToolsTotal).toBe(40)
    })

    it('writes a name the call tool could not run, with why', async () => {
        const { lines, log } = recorder()
        const callTool = toolCallTool(name => name === 'fs_read', HELD_LINEAR, name => (name === 'shell_exec' ? 'shell' : null), log)[TOOL_CALL_TOOL]
        for (const asked of ['fs_read', 'linear_list_issues', 'list_issues', 'shell_exec', 'trigger_explode']) await callTool.execute!({ tool: asked }, options)
        expect(lines.map(line => [line.level, line.message, line.fields.asked, line.fields.reason])).toEqual([
            ['warn', 'held tool not found', 'fs_read', 'inList'],
            ['warn', 'held tool not found', 'linear_list_issues', 'mcp'],
            ['warn', 'held tool not found', 'list_issues', 'mcpName'],
            ['warn', 'held tool not found', 'shell_exec', 'switchedOff'],
            ['warn', 'held tool not found', 'trigger_explode', 'none'],
        ])
        lines.length = 0
        const claude: McpReach = { tools: [], held: false, cliSearch: { tool: 'ToolSearch', servers: ['shopify'] } }
        await bridgedToolCallTool(() => undefined, () => false, undefined, log, claude)[TOOL_CALL_TOOL].execute!({ tool: 'mcp__shopify__get_order' }, options)
        expect(lines.map(line => [line.fields.asked, line.fields.reason])).toEqual([['mcp__shopify__get_order', 'cliDeferred']])
    })

    it('writes arguments a tool refused, on the engine loop and on the bridge of a CLI', async () => {
        const { lines, log } = recorder()
        const create = checkingItsArguments('trigger_create', tool({ description: 'Create a webhook trigger.', inputSchema: z.object({ slug: z.string() }), execute: async () => 'created' }), log)
        await create.execute!({ name: 'stripe' } as never, options)
        const bridged = bridgedToolCallTool(name => (name === 'trigger_create' ? tool({ description: 'Create.', inputSchema: z.object({ slug: z.string() }), execute: async () => 'created' }) : undefined), () => false, undefined, log)[TOOL_CALL_TOOL]
        await expect(bridged.execute!({ tool: 'trigger_create', arguments: { name: 'stripe' } }, options)).rejects.toThrow('These arguments do not fit trigger_create')
        await bridged.execute!({ tool: 'trigger_explode' }, options)
        expect(lines.map(line => [line.message, line.fields.tool ?? line.fields.asked])).toEqual([
            ['held tool arguments rejected', 'trigger_create'],
            ['held tool arguments rejected', 'trigger_create'],
            ['held tool not found', 'trigger_explode'],
        ])
    })
})
