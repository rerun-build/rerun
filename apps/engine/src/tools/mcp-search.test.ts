import { dynamicTool, jsonSchema } from 'ai'
import { describe, expect, it } from 'vitest'
import {
    MCP_EAGER_PAYLOAD_CHARS,
    MCP_SEARCH_TOOL,
    mcpSearchTool,
    mcpServerToolCounts,
    mcpServerTools,
    mcpToolCatalog,
    mcpToolsAreDeferred,
    searchMcpTools,
} from './mcp-search.js'
import { SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT, sentToolNames } from './held-search.js'

const tool = (name: string, description?: string) => ({ name, description, inputSchema: { type: 'object' as const } })

const catalog = mcpToolCatalog([
    {
        name: 'linear',
        tools: [
            tool('list_issues', 'List the issues of a team, filtered by state or assignee.'),
            tool('create_issue', 'Create an issue in a team.'),
            tool('list_teams', 'List the teams of the workspace.'),
            tool('save_comment', 'Post a comment on an issue.'),
        ],
    },
    {
        name: 'discord',
        tools: [tool('getChannelMessages', 'Read the latest messages of a channel.'), tool('send_message', 'Send a message to a channel.'), tool('list_guilds')],
    },
])

const namesOf = (query: Parameters<typeof searchMcpTools>[1]) => searchMcpTools(catalog, query).matches.map(entry => entry.name)

describe('mcpToolCatalog', () => {
    it('names each tool as the loop registers it and keeps its server', () => {
        expect(catalog[0]).toEqual({ name: 'linear_list_issues', server: 'linear', tool: 'list_issues', description: 'List the issues of a team, filtered by state or assignee.', inputSchema: { type: 'object' } })
        expect(catalog.map(entry => entry.name)).toEqual([
            'linear_list_issues',
            'linear_create_issue',
            'linear_list_teams',
            'linear_save_comment',
            'discord_getChannelMessages',
            'discord_send_message',
            'discord_list_guilds',
        ])
        expect(catalog.at(-1)?.description).toBe('')
    })

    it('keeps one entry, the last, for two servers whose tools get the same name', () => {
        const colliding = mcpToolCatalog([
            { name: 'a_b', tools: [tool('c', 'first')] },
            { name: 'a', tools: [tool('b_c', 'second')] },
        ])
        expect(colliding).toEqual([{ name: 'a_b_c', server: 'a', tool: 'b_c', description: 'second', inputSchema: { type: 'object' } }])
    })

    it('carries the schema and the description the model would get with the tool in its list', () => {
        const properties = { id: { type: 'string' }, url: { type: 'string' } }
        const union = { name: 'read_page', description: 'Read a page.', inputSchema: { type: 'object' as const, properties, oneOf: [{ required: ['id'] }, { required: ['url'] }] } }
        expect(mcpToolCatalog([{ name: 'notion', tools: [union] }])).toEqual([
            { name: 'notion_read_page', server: 'notion', tool: 'read_page', description: 'Read a page.\n\nProvide exactly one of: id, url.', inputSchema: { type: 'object', properties } },
        ])
    })
})

describe('searchMcpTools', () => {
    it('ranks a word of the name above the same word in a description', () => {
        expect(namesOf({ query: 'issue' })).toEqual(['linear_list_issues', 'linear_create_issue', 'linear_save_comment'])
    })

    it('adds up the words of the query, so the tool carrying most of them comes first', () => {
        expect(namesOf({ query: 'create an issue' })[0]).toBe('linear_create_issue')
        expect(namesOf({ query: 'send discord message' })[0]).toBe('discord_send_message')
    })

    it('reads camelCase names and plurals as the words they are', () => {
        expect(namesOf({ query: 'channel message' })).toEqual(['discord_getChannelMessages', 'discord_send_message'])
    })

    it('leaves the filler words of a sentence out, and looks for a short word whole', () => {
        expect(namesOf({ query: 'create an issue' })).toEqual(['linear_create_issue', 'linear_list_issues', 'linear_save_comment'])
        expect(namesOf({ query: 'send it to a channel' })).toEqual(['discord_send_message', 'discord_getChannelMessages'])
        expect(namesOf({ query: 'an' })).toEqual(['linear_create_issue', 'linear_save_comment'])
    })

    it('reads the camelCase of the query too, next to other words', () => {
        expect(namesOf({ query: 'getChannelMessages sendMessage' })).toEqual(['discord_getChannelMessages', 'discord_send_message'])
        expect(namesOf({ query: 'ListTeams' })[0]).toBe('linear_list_teams')
    })

    it('gives exactly the tools asked for by their full names', () => {
        expect(namesOf({ query: 'linear_list_teams' })).toEqual(['linear_list_teams'])
        expect(namesOf({ query: 'discord_send_message, LINEAR_SAVE_COMMENT' })).toEqual(['linear_save_comment', 'discord_send_message'])
    })

    it('tells the tools asked for by a name from the ones found by words', () => {
        const namedOf = (query: Parameters<typeof searchMcpTools>[1]) => searchMcpTools(catalog, query).named.map(entry => entry.name)
        expect(namedOf({ query: 'discord_send_message, LINEAR_SAVE_COMMENT' })).toEqual(['linear_save_comment', 'discord_send_message'])
        expect(namedOf({ query: 'linear_list_teams comment' })).toEqual(['linear_list_teams'])
        expect(namedOf({ query: 'list_teams', server: 'linear' })).toEqual(['linear_list_teams'])
        expect(namedOf({ query: 'channel message' })).toEqual([])
    })

    it('reads names quoted, in a JSON array, or several names a tool has on its server', () => {
        const namedOf = (query: Parameters<typeof searchMcpTools>[1]) => searchMcpTools(catalog, query).named.map(entry => entry.name)
        expect(namedOf({ query: 'list_teams, save_comment', server: 'linear' })).toEqual(['linear_list_teams', 'linear_save_comment'])
        expect(namedOf({ query: '"linear_list_teams", `discord_send_message`' })).toEqual(['linear_list_teams', 'discord_send_message'])
        expect(namedOf({ query: '["linear_save_comment"]' })).toEqual(['linear_save_comment'])
        expect(namedOf({ query: 'list_teams comment' })).toEqual([])
    })

    it('puts a tool named like the query first, then the ones carrying its words', () => {
        expect(namesOf({ query: 'LIST_TEAMS' })).toEqual(['linear_list_teams', 'linear_list_issues', 'discord_list_guilds', 'linear_create_issue'])
        expect(namesOf({ query: 'linear_list_teams comment' }).slice(0, 2)).toEqual(['linear_list_teams', 'linear_save_comment'])
    })

    it('keeps the search inside a server, whatever its case', () => {
        expect(namesOf({ query: 'list', server: 'Discord' })).toEqual(['discord_list_guilds'])
        expect(namesOf({ query: 'list', server: 'nowhere' })).toEqual([])
    })

    it('finds nothing without a query', () => {
        expect(searchMcpTools(catalog, {})).toEqual({ matches: [], total: 0, named: [] })
        expect(searchMcpTools(catalog, { query: '   ', server: 'discord' })).toEqual({ matches: [], total: 0, named: [] })
    })

    it('finds nothing for words no tool carries', () => {
        expect(searchMcpTools(catalog, { query: 'invoice refund' })).toEqual({ matches: [], total: 0, named: [] })
    })

    it('caps the matches and still counts them all', () => {
        const wide = mcpToolCatalog([{ name: 'big', tools: Array.from({ length: 50 }, (_, i) => tool(`get_record_${i}`)) }])
        expect(searchMcpTools(wide, { query: 'record' })).toMatchObject({ total: 50, matches: { length: SEARCH_DEFAULT_LIMIT } })
        expect(searchMcpTools(wide, { query: 'record', limit: 3 }).matches).toHaveLength(3)
        expect(searchMcpTools(wide, { query: 'record', limit: 500 }).matches).toHaveLength(SEARCH_MAX_LIMIT)
        expect(searchMcpTools(wide, { query: 'record', limit: 0 }).matches).toHaveLength(1)
    })
})

describe('mcpServerTools', () => {
    it('gives the tools of one server, whatever the case of its name', () => {
        expect(mcpServerTools(catalog, ' Discord ').map(entry => entry.tool)).toEqual(['getChannelMessages', 'send_message', 'list_guilds'])
        expect(mcpServerTools(catalog, 'nowhere')).toEqual([])
    })
})

describe('mcpToolsAreDeferred', () => {
    const toolsWeighing = (descriptionChars: number) => ({
        srv_tool: dynamicTool({ description: 'x'.repeat(descriptionChars), inputSchema: jsonSchema({ type: 'object' }), execute: async () => '' }),
    })

    it('leaves a light set loaded and defers a heavy one', () => {
        expect(mcpToolsAreDeferred({})).toBe(false)
        expect(mcpToolsAreDeferred(toolsWeighing(1_000))).toBe(false)
        expect(mcpToolsAreDeferred(toolsWeighing(MCP_EAGER_PAYLOAD_CHARS))).toBe(true)
    })
})

describe('mcpServerToolCounts', () => {
    it('counts the tools of each server', () => {
        expect([...mcpServerToolCounts(catalog)]).toEqual([
            ['linear', 4],
            ['discord', 3],
        ])
    })
})

describe('mcp_search', () => {
    function searchWith(entries = catalog) {
        const search = mcpSearchTool(entries)[MCP_SEARCH_TOOL] as unknown as { execute: (input: Record<string, unknown>, options: unknown) => Promise<Record<string, unknown>> }
        return (input: Record<string, unknown>) => search.execute(input, { toolCallId: 'c', messages: [] })
    }

    const ONE_LINE_NOTE = `One-line descriptions only: call ${MCP_SEARCH_TOOL} again with the exact names of the tools you will run, several at once, to get their input schemas.`

    it('gives the name and one line of the tools found by words, without their input schemas', async () => {
        expect(await searchWith()({ query: 'send message', server: 'discord', limit: 1 })).toEqual({
            tools: [{ name: 'discord_send_message', description: 'Send a message to a channel.' }],
            total: 2,
            note: `${ONE_LINE_NOTE} 1 more match: narrow the query or raise the limit to get them.`,
        })
    })

    it('gives the whole description and the input schema of the tools asked for by name', async () => {
        const readPage = { name: 'read_page', description: 'Read a page.\n\nGive its id or its url.', inputSchema: { type: 'object' as const, properties: { id: { type: 'string' } } } }
        const run = searchWith(mcpToolCatalog([{ name: 'notion', tools: [readPage, tool('search', 'Search the workspace.')] }]))
        expect(await run({ query: 'notion_read_page' })).toEqual({
            tools: [{ name: 'notion_read_page', description: 'Read a page.\n\nGive its id or its url.', inputSchema: { type: 'object', properties: { id: { type: 'string' } } } }],
            total: 1,
        })
        expect(await run({ query: 'read_page', server: 'notion' })).toMatchObject({ tools: [{ name: 'notion_read_page', inputSchema: { type: 'object' } }] })
    })

    it('gives a schema only to the tools named, when names and words are mixed', async () => {
        const { tools, note } = (await searchWith()({ query: 'linear_list_teams comment' })) as { tools: Array<Record<string, unknown>>; note: string }
        expect(tools.slice(0, 2)).toEqual([
            { name: 'linear_list_teams', description: 'List the teams of the workspace.', inputSchema: { type: 'object' } },
            { name: 'linear_save_comment', description: 'Post a comment on an issue.' },
        ])
        expect(note).toBe(ONE_LINE_NOTE)
    })

    it('cuts a description found by words to its first line, and a long line to a few hundred characters', async () => {
        const run = searchWith(mcpToolCatalog([{ name: 'big', tools: [tool('export_csv', '\n  Export a table as CSV.\nThe columns follow the view.'), tool('export_pdf', `${'a'.repeat(300)} pdf`)] }]))
        const { tools } = (await run({ query: 'export' })) as { tools: Array<{ description: string }> }
        expect(tools[0].description).toBe('Export a table as CSV.')
        expect(tools[1].description).toBe(`${'a'.repeat(199)}…`)
    })

    it('answers a search by words over a heavy connector in a fraction of the schemas it used to carry', async () => {
        const property = (i: number) => [`$param${i}`, { type: 'string', description: `An OData query parameter of the request, with a long explanation of its syntax and its limits number ${i}.` }]
        const heavy = (name: string) => ({ name, description: `Microsoft Graph: ${name.replaceAll('-', ' ')}.\nSee the Graph documentation.`, inputSchema: { type: 'object' as const, properties: Object.fromEntries(Array.from({ length: 30 }, (_, i) => property(i))) } })
        const graph = mcpToolCatalog([{ name: 'ms365', tools: ['list-calendar-events', 'get-calendar-view', 'create-calendar-event', 'update-calendar-event', 'delete-calendar-event', 'accept-calendar-event', 'decline-calendar-event', 'list-calendars'].map(heavy) }])
        const schemas = JSON.stringify(graph.map(entry => entry.inputSchema)).length
        const found = JSON.stringify(await searchWith(graph)({ query: 'calendar event' }))
        expect(schemas).toBeGreaterThan(30_000)
        expect(found).not.toContain('inputSchema')
        expect(found.length).toBeLessThan(1_500)
        expect(JSON.stringify(await searchWith(graph)({ query: 'ms365_get-calendar-view' })).length).toBeLessThan(schemas / 6)
    })

    it('lists the names of a server, without their schemas', async () => {
        const listing = await searchWith()({ server: 'Discord' })
        expect(listing).toMatchObject({ names: ['discord_getChannelMessages', 'discord_send_message', 'discord_list_guilds'], total: 3 })
        expect(listing).not.toHaveProperty('tools')
    })

    it('names the servers when it is given nothing, an unknown server or words no tool carries', async () => {
        const run = searchWith()
        const servers = 'Your servers: linear (4 tools), discord (3 tools).'
        expect(await run({})).toEqual({ tools: [], note: `Give a query, or a server to list its tools. ${servers}` })
        expect(await run({ query: 'list', server: 'slack' })).toEqual({ tools: [], note: `No connected server is named "slack". ${servers}` })
        expect(await run({ query: 'invoice refund' })).toEqual({ tools: [], note: `No tool matches these words. Try other words, or list a server's tools. ${servers}` })
    })

    it('answers the same search the same way, keeping nothing from one call to the next', async () => {
        const run = searchWith()
        const first = await run({ query: 'linear_list_teams' })
        await run({ query: 'discord_list_guilds' })
        expect(await run({ query: 'linear_list_teams' })).toEqual(first)
    })
})

describe('sentToolNames', () => {
    const noop = dynamicTool({ description: 'x', inputSchema: jsonSchema({ type: 'object' }), execute: async () => '' })
    const tools = { fs_read: noop, linear_list_issues: noop, linear_create_issue: noop, [MCP_SEARCH_TOOL]: noop }

    it('leaves out every held-back tool, in the order of the set', () => {
        expect(sentToolNames(tools, catalog.filter(entry => entry.server === 'linear'))).toEqual(['fs_read', MCP_SEARCH_TOOL])
        expect(sentToolNames(tools, [])).toEqual(['fs_read', 'linear_list_issues', 'linear_create_issue', MCP_SEARCH_TOOL])
    })
})
