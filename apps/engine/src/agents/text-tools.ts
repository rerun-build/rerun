import matter from 'gray-matter'

// Rerun's tools for a model that takes none of its own (Microsoft 365 Copilot): each tool is described
// as a Markdown code block whose language is the tool's name and whose body is its arguments in YAML,
// and the model calls it by writing that block. YAML rather than JSON: a long body (a skill with its
// own `---` header, nested code blocks) goes in a block scalar `|` without escaping. Measured on
// Copilot (16/12/2026): several blocks in one reply are parallel calls, and a validation error sent
// back in `<tool_response error="true">` is fixed on the next turn.
//
// The markers of `fake-tool-call-stream.ts` (`<function_calls>`) never appear here: the guard would cut
// the reply.

type JsonSchema = { type?: string | string[]; description?: string; properties?: Record<string, JsonSchema>; required?: string[]; enum?: unknown[]; items?: JsonSchema; anyOf?: JsonSchema[] }
export type TextTool = { name: string; description?: string; inputSchema: JsonSchema }
export type TextToolCall = { toolName: string; input: Record<string, unknown> }

const ARGUMENT_DESCRIPTION_CHARS = 140
const TOOL_DESCRIPTION_CHARS = 500

function typeHint(schema: JsonSchema): string {
    if (schema.enum) return schema.enum.map(String).join(' | ')
    const type = Array.isArray(schema.type) ? schema.type.filter(t => t !== 'null').join(' | ') : schema.type
    if (type === 'array') return `list of ${schema.items ? typeHint(schema.items) : 'values'}`
    if (type === 'object' && schema.properties) {
        const required = new Set(schema.required ?? [])
        return `{ ${Object.entries(schema.properties)
            .map(([key, value]) => `${key}${required.has(key) ? '' : '?'}: ${typeHint(value)}`)
            .join(', ')} }`
    }
    if (schema.anyOf) return schema.anyOf.map(typeHint).join(' | ')
    return type ?? 'value'
}

function shortened(text: string | undefined, max: number): string {
    const flat = (text ?? '').replace(/\s+/g, ' ').trim()
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function toolTemplate(tool: TextTool): string {
    const required = new Set(tool.inputSchema.required ?? [])
    const lines = Object.entries(tool.inputSchema.properties ?? {}).map(([key, schema]) => {
        const hint = `${typeHint(schema)}${required.has(key) ? '' : ', optional'}`
        const about = shortened(schema.description, ARGUMENT_DESCRIPTION_CHARS)
        return `${key}: <${hint}>${about ? `  # ${about}` : ''}`
    })
    return `\`\`\`${tool.name}\n${lines.join('\n') || '# no arguments'}\n\`\`\`\n${shortened(tool.description, TOOL_DESCRIPTION_CHARS)}`
}

const FRAMING = `You work through the tools listed in the <tools> block: they are connected to the real workspace and act for real. To use a tool, write a Markdown code block whose language tag is the tool name, holding its arguments as YAML (one "name: value" per line; a long or multi-line text goes in a YAML block scalar, "name: |" followed by the text indented by two spaces; lists and objects in YAML or JSON). The app runs each block and sends the real result back in a <tool_response> block. You have not used any tool yet in this conversation, so you do not know yet what they return: start with tool blocks rather than a question or a statement that you cannot reach something. You can write several tool blocks in one reply when they do not depend on each other. Only say something is done once a <tool_response> shows it. When the task is done, reply to the person in plain text, without any tool block.`

// Below the list, on every message: measured, the instruction to act only holds there, not in the brief.
const REMINDER = 'You have no built-in action of your own in this conversation (no web search, memory, reminder, email, calendar or file action of yours): the only way to act is a tool block from this list. These tools are live and act on the real workspace: do the work with tool blocks (YAML arguments), never say a tool is unavailable without writing its block first.'
const SEARCH_REMINDER = ' A capability not listed here (schedules, triggers, apps, coworkers, brain, notifications…) is found with tool_search, then run with tool_call.'
const FIRST_MOVE = 'Your reply to the message below must start with the tool block(s) of your first step.'

export function toolsBlock(tools: TextTool[], { firstMove = false }: { firstMove?: boolean } = {}): string {
    const reminder = REMINDER + (tools.some(tool => tool.name === 'tool_search') ? SEARCH_REMINDER : '')
    return `<tools>\n${tools.map(toolTemplate).join('\n\n')}\n</tools>\n\n${FRAMING}\n${reminder}${firstMove ? `\n${FIRST_MOVE}` : ''}`
}

export const NUDGE = 'The tools in the <tools> block above are connected and working in this conversation. A tool that is not in the list is found with tool_search, then run with tool_call. Continue now: write the tool blocks for your next step, not a description of it.'

export function brokenBlocksNudge(broken: string[]): string {
    return `The arguments of your ${broken.join(', ')} block are not valid YAML. Write the block again with valid YAML.`
}

const DENIES_TOOLS = /(can(?:'|’)?t|cannot|could(?:n(?:'|’)t| not)|was(?:n(?:'|’)t| not) available|were(?:n(?:'|’)t| not) available|not possible|unable to|don(?:'|’)t have|do not have|not available|no access|isn(?:'|’)t available|aren(?:'|’)t available|did not execute|ne peux pas|pas disponibles?|pas accès|pas accessible|n(?:'|’)est pas accessible)/i
// A reply that announces what it is about to do, and stops there.
const ANNOUNCES = /^(?:[^.!?\n]{0,80})\b(I(?:'|’)ll|I will|let me|I am going to|I(?:'|’)m going to|je vais|je reprends|je (?:le |la |les |l(?:'|’))?(?:programme|enregistre|crée|cree|vérifie|verifie|note|mets|lance|ajoute))\b/i

// Past this, a reply without a block is an answer, not an announcement.
export const SHORT_REPLY_CHARS = 700

// A reply with no block that should have had one: it says it cannot, it announces an action without
// doing it, or one of its blocks is not YAML. Measured: two nudges at most bring the blocks back. Once a
// tool already answered in this turn (`afterTools`), "I couldn't find…" is the result, not a refusal.
export function needsNudge(text: string, broken: string[], { afterTools = false }: { afterTools?: boolean } = {}): boolean {
    if (broken.length) return true
    if (!afterTools && DENIES_TOOLS.test(text)) return true
    return text.length < SHORT_REPLY_CHARS && ANNOUNCES.test(text.trim())
}

function parseArguments(body: string): Record<string, unknown> | null {
    try {
        const data = matter(`---\n${body}\n---\n`).data as unknown
        if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
        if (data == null && !body.trim()) return {}
    } catch {
        // Not YAML: read it line by line below.
    }
    const out: Record<string, unknown> = {}
    for (const line of body.split('\n')) {
        const at = line.indexOf(':')
        if (at < 1) continue
        const raw = line.slice(at + 1).trim()
        try {
            out[line.slice(0, at).trim()] = /^[[{]/.test(raw) ? JSON.parse(raw) : raw
        } catch {
            out[line.slice(0, at).trim()] = raw
        }
    }
    return Object.keys(out).length ? out : null
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// A block opens on a line of three backticks and the tool's name, and closes on a line that starts with
// three backticks, even with text stuck after them (```I can't… seen for real). A code block the model
// writes inside an argument is indented under its YAML key, so it never closes the block.
function fencePattern(names: string[]): RegExp {
    return new RegExp(`^\`\`\`(${names.map(escapeRegExp).join('|')})[ \\t]*\\n([\\s\\S]*?)^\`\`\``, 'gm')
}

// A block still holding the template of the list (`path: <string>`) is the model echoing the list.
const TEMPLATE_ECHO = /:\s*<(?:string|object|boolean|number|integer|list of|value)[^>]*>/

export function parseToolCalls(text: string, names: string[]): { calls: TextToolCall[]; before: string; broken: string[] } {
    if (!names.length) return { calls: [], before: text, broken: [] }
    const calls: TextToolCall[] = []
    const broken: string[] = []
    let before: string | null = null
    for (const match of text.matchAll(fencePattern(names))) {
        before ??= text.slice(0, match.index)
        const body = match[2] ?? ''
        const input = TEMPLATE_ECHO.test(body) ? null : parseArguments(body)
        const toolName = match[1]!
        if (!input) {
            broken.push(toolName)
            continue
        }
        if (!calls.some(call => call.toolName === toolName && JSON.stringify(call.input) === JSON.stringify(input))) calls.push({ toolName, input })
    }
    return { calls, before: before ?? text, broken }
}

// What may be shown while the reply streams: the text before anything that could open a tool block.
export function showable(text: string): string {
    const fence = text.search(/^```/m)
    if (fence >= 0) return text.slice(0, fence)
    const lastLine = text.lastIndexOf('\n')
    const tail = text.slice(lastLine + 1)
    return '```'.startsWith(tail) || tail.startsWith('`') ? text.slice(0, lastLine + 1) : text
}

type ToolOutput = { type?: string; value?: unknown }

// A result as the model reads it, failed ones marked: the model fixes its arguments on the next turn.
export function toolResponse(toolName: string, output: ToolOutput | undefined): string {
    const value = output == null ? '' : typeof output.value === 'string' ? output.value : JSON.stringify(output.value)
    const failed = output?.type?.startsWith('error') ? ' error="true"' : ''
    return `<tool_response name="${toolName}"${failed}>\n${value}\n</tool_response>`
}

// A call Rerun already made, written back the way the model writes one.
export function toolCallBlock(toolName: string, input: unknown): string {
    return `\`\`\`${toolName}\n${JSON.stringify(input)}\n\`\`\``
}
