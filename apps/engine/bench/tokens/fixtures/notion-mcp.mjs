// A stdio MCP server shaped like the Notion connector: its tools carry schemas as heavy as the real
// ones, so the Chief of Staff reaches them the way it does in production. One database, "Tâches",
// with three tasks. Every call is written to the file named by its first argument, which the
// `cos-notion` scenario reads.
import { appendFileSync } from 'node:fs'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const CALL_LOG = process.argv[2]

const RICH_TEXT = {
    type: 'array',
    description: 'Rich text: an array of text objects. Each one has a type (text, mention, equation), its content, its annotations (bold, italic, strikethrough, underline, code, color) and an optional link. The plain text of the whole array is what most readers show.',
    items: {
        type: 'object',
        properties: {
            type: { type: 'string', enum: ['text', 'mention', 'equation'] },
            text: { type: 'object', properties: { content: { type: 'string', description: 'The text itself, at most 2,000 characters per object.' }, link: { type: 'object', properties: { url: { type: 'string' } } } } },
            annotations: {
                type: 'object',
                properties: {
                    bold: { type: 'boolean' },
                    italic: { type: 'boolean' },
                    strikethrough: { type: 'boolean' },
                    underline: { type: 'boolean' },
                    code: { type: 'boolean' },
                    color: { type: 'string', enum: ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red', 'gray_background', 'brown_background', 'orange_background', 'yellow_background', 'green_background', 'blue_background', 'purple_background', 'pink_background', 'red_background'] },
                },
            },
        },
    },
}
const FILTER = {
    type: 'object',
    description: 'A filter on the properties of the database: a property filter ({ property, <type>: { equals | does_not_equal | contains | does_not_contain | starts_with | ends_with | is_empty | is_not_empty | before | after | on_or_before | on_or_after } }) or a compound one ({ and: [...] } or { or: [...] }), nested up to two levels.',
    properties: { property: { type: 'string' }, and: { type: 'array', items: { type: 'object' } }, or: { type: 'array', items: { type: 'object' } } },
}
const SORTS = { type: 'array', description: 'How to sort the results: by a property ({ property, direction }) or by a timestamp ({ timestamp: created_time | last_edited_time, direction }), direction ascending or descending.', items: { type: 'object', properties: { property: { type: 'string' }, timestamp: { type: 'string', enum: ['created_time', 'last_edited_time'] }, direction: { type: 'string', enum: ['ascending', 'descending'] } } } }
const PAGING = { start_cursor: { type: 'string', description: 'The cursor of the next page, from next_cursor of the previous response.' }, page_size: { type: 'integer', minimum: 1, maximum: 100, description: 'How many results per page, 100 at most.' } }
const PROPERTY_VALUES = {
    type: 'object',
    description: 'The values of the properties of the page, keyed by property name or id. A title property takes { title: rich text }, a rich text one { rich_text: rich text }, a select { select: { name } }, a multi-select { multi_select: [{ name }] }, a date { date: { start, end, time_zone } }, a person { people: [{ id }] }, a checkbox { checkbox }, a number { number }, a URL { url }, an email { email }, a relation { relation: [{ id }] }.',
    additionalProperties: { type: 'object', properties: { title: RICH_TEXT, rich_text: RICH_TEXT, select: { type: 'object', properties: { name: { type: 'string' } } }, multi_select: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' } } } }, date: { type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' }, time_zone: { type: 'string' } } }, checkbox: { type: 'boolean' }, number: { type: 'number' }, url: { type: 'string' }, email: { type: 'string' }, people: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } }, relation: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' } } } } } },
}
const BLOCKS = { type: 'array', description: 'The content of the page as blocks: paragraph, heading_1, heading_2, heading_3, bulleted_list_item, numbered_list_item, to_do, toggle, quote, callout, code, divider, each with its rich text and children.', items: { type: 'object', properties: { type: { type: 'string' }, paragraph: { type: 'object', properties: { rich_text: RICH_TEXT } }, to_do: { type: 'object', properties: { rich_text: RICH_TEXT, checked: { type: 'boolean' } } } } } }

const TOOLS = [
    ['notion-search', 'Search the workspace of the user: pages, databases and their data sources, by title and content. Returns the id, the title, the type and the URL of each result, most relevant first.', { query: { type: 'string', description: 'What to search for, in the words of the user.' }, filter: { type: 'object', properties: { value: { type: 'string', enum: ['page', 'database', 'data_source'] }, property: { type: 'string', enum: ['object'] } } }, sort: { type: 'object', properties: { direction: { type: 'string', enum: ['ascending', 'descending'] }, timestamp: { type: 'string', enum: ['last_edited_time'] } } }, ...PAGING }, ['query']],
    ['notion-fetch', 'Fetch a page, a database or a data source by its id or URL: its properties, its schema for a database, and its content as Markdown for a page.', { id: { type: 'string', description: 'The id or the URL of the page, database or data source.' } }, ['id']],
    ['notion-query-data-sources', 'Query the rows of one or more data sources of a database, with a filter and sorts. Returns each row as a page with its properties.', { data_source_ids: { type: 'array', items: { type: 'string' }, description: 'The ids of the data sources to query, from notion-fetch of the database.' }, filter: FILTER, sorts: SORTS, filter_properties: { type: 'array', items: { type: 'string' }, description: 'Only return these properties.' }, ...PAGING }, ['data_source_ids']],
    ['notion-create-pages', 'Create one or more pages, as children of a page or as rows of a data source. Each page takes its properties and, optionally, its content.', { parent: { type: 'object', description: 'Where the pages go: { data_source_id } for rows of a database, { page_id } for subpages.', properties: { data_source_id: { type: 'string' }, page_id: { type: 'string' }, database_id: { type: 'string' } } }, pages: { type: 'array', items: { type: 'object', properties: { properties: PROPERTY_VALUES, content: { type: 'string', description: 'The content of the page in Notion-flavored Markdown.' }, children: BLOCKS, icon: { type: 'object' }, cover: { type: 'object' } } } } }, ['parent', 'pages']],
    ['notion-update-page', 'Update the properties or the content of a page: replace its content, insert after a passage, or change its properties.', { page_id: { type: 'string' }, command: { type: 'string', enum: ['update_properties', 'replace_content', 'insert_content_after', 'replace_content_range'] }, properties: PROPERTY_VALUES, new_str: { type: 'string' }, selection_with_ellipsis: { type: 'string' } }, ['page_id', 'command']],
    ['notion-create-database', 'Create a database under a page, with its properties: title, rich text, number, select, multi-select, date, people, checkbox, URL, email, relation, formula, rollup.', { parent: { type: 'object', properties: { page_id: { type: 'string' } } }, title: RICH_TEXT, properties: { type: 'object', additionalProperties: { type: 'object' } } }, ['parent', 'properties']],
    ['notion-get-comments', 'List the comments of a page or of a block, with their author and their rich text.', { block_id: { type: 'string' }, ...PAGING }, ['block_id']],
    ['notion-create-comment', 'Add a comment to a page, or reply in a discussion.', { parent: { type: 'object', properties: { page_id: { type: 'string' } } }, discussion_id: { type: 'string' }, rich_text: RICH_TEXT }, ['rich_text']],
    ['notion-get-users', 'List the users of the workspace, or find one by name or email.', { query: { type: 'string' }, ...PAGING }, []],
    ['notion-move-pages', 'Move pages or databases under another parent.', { page_or_database_ids: { type: 'array', items: { type: 'string' } }, new_parent: { type: 'object', properties: { page_id: { type: 'string' }, data_source_id: { type: 'string' } } } }, ['page_or_database_ids', 'new_parent']],
]

const tools = TOOLS.map(([name, description, properties, required]) => ({ name, description, inputSchema: { type: 'object', properties, required } }))

const DATABASE = { object: 'database', id: 'db-taches', title: 'Tâches', url: 'https://www.notion.so/acme/db-taches', data_sources: [{ id: 'ds-taches', name: 'Tâches' }], schema: { Nom: 'title', Statut: 'select: À faire, En cours, Fait', Échéance: 'date', Responsable: 'people' } }
const ROWS = [
    { id: 'p-1', properties: { Nom: 'Préparer le devis Lumière', Statut: 'En cours', Échéance: '2026-12-15' } },
    { id: 'p-2', properties: { Nom: 'Appeler le fournisseur de farine', Statut: 'À faire', Échéance: '2026-12-16' } },
    { id: 'p-3', properties: { Nom: 'Mettre à jour le site', Statut: 'Fait', Échéance: '2026-12-10' } },
]

const answer = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const server = new Server({ name: 'notion', version: '1.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
server.setRequestHandler(CallToolRequestSchema, async request => {
    const tool = tools.find(candidate => candidate.name === request.params.name)
    const args = request.params.arguments ?? {}
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown tool ${request.params.name}` }] }
    const missing = tool.inputSchema.required.filter(key => args[key] === undefined)
    if (missing.length > 0) return { isError: true, content: [{ type: 'text', text: `Missing required parameter: ${missing.join(', ')}` }] }
    if (CALL_LOG) appendFileSync(CALL_LOG, `${JSON.stringify({ tool: tool.name, args })}\n`)
    if (tool.name === 'notion-search') return answer({ results: [{ object: 'database', id: DATABASE.id, title: DATABASE.title, url: DATABASE.url }] })
    if (tool.name === 'notion-fetch') return answer(String(args.id).includes('ds-') ? { ...DATABASE.data_sources[0], schema: DATABASE.schema } : DATABASE)
    if (tool.name === 'notion-query-data-sources') return answer({ results: ROWS, has_more: false })
    if (tool.name === 'notion-create-pages') return answer({ pages: (args.pages ?? []).map((_, i) => ({ id: `p-new-${i + 1}`, url: `https://www.notion.so/acme/p-new-${i + 1}` })) })
    return answer({ results: [] })
})
await server.connect(new StdioServerTransport())
