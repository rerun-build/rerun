import { describe, expect, it } from 'vitest'
import { HISTORY_HEADER, agyFinishReason, agyPromptBlocks, agyToolCall, agyToolResult, agyUsage, isAgyFileRead, isClientMcpCall, promptSystem, type Prompt } from './antigravity-stream.js'

describe('agyToolCall', () => {
    it('writes an eager tool of a client server the way Claude names it, without the summary Antigravity adds', () => {
        expect(agyToolCall({ name: 'mcp_rerun_ask_user', rawInput: { question: 'Q?', toolSummary: 'Ask' } }, ['rerun'])).toEqual({ toolName: 'mcp__rerun__ask_user', input: { question: 'Q?' } })
    })

    it('reads the server of a lazy call out of its arguments', () => {
        expect(agyToolCall({ name: 'call_mcp_tool', rawInput: { ServerName: 'notion', ToolName: 'search', Arguments: { q: 'x' } } }, ['rerun'])).toEqual({ toolName: 'mcp__notion__search', input: { q: 'x' } })
        expect(agyToolCall({ title: 'MCP Tool search', rawInput: { ServerName: 'notion', ToolName: 'search' } }, [])).toEqual({ toolName: 'mcp__notion__search', input: {} })
    })

    it('takes the longest server a name can belong to', () => {
        expect(agyToolCall({ name: 'mcp_google_drive_list' }, ['google', 'google_drive'])).toEqual({ toolName: 'mcp__google_drive__list', input: {} })
    })

    it('takes off the 8 hex characters Antigravity sometimes puts before a tool of Rerun, and only then', () => {
        const bridge = new Set(['fs_list'])
        expect(agyToolCall({ name: 'mcp_rerun_aaca1482_fs_list', rawInput: { path: '.' } }, ['rerun'], bridge)).toEqual({ toolName: 'mcp__rerun__fs_list', input: { path: '.' } })
        expect(agyToolCall({ name: 'mcp_rerun_fs_list' }, ['rerun'], bridge).toolName).toBe('mcp__rerun__fs_list')
        expect(agyToolCall({ name: 'mcp_rerun_deadbeef_report' }, ['rerun'], bridge).toolName).toBe('mcp__rerun__deadbeef_report')
    })

    it('writes a server agy knows by a short name back under its own name, eager or lazy', () => {
        const realNames = new Map([['gsc', 'google-search-console']])
        expect(agyToolCall({ name: 'mcp_gsc_GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY', rawInput: { site_url: 's' } }, ['rerun', 'gsc'], new Set(), realNames)).toEqual({
            toolName: 'mcp__google-search-console__GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY',
            input: { site_url: 's' },
        })
        expect(agyToolCall({ name: 'call_mcp_tool', rawInput: { ServerName: 'gsc', ToolName: 'GOOGLE_SEARCH_CONSOLE_LIST_SITES', Arguments: {} } }, ['rerun', 'gsc'], new Set(), realNames).toolName).toBe('mcp__google-search-console__GOOGLE_SEARCH_CONSOLE_LIST_SITES')
        expect(agyToolCall({ name: 'call_mcp_tool', rawInput: { ServerName: 'notion', ToolName: 'search' } }, ['rerun', 'gsc'], new Set(), realNames).toolName).toBe('mcp__notion__search')
    })

    it('leaves a tool of Antigravity itself as it is', () => {
        expect(agyToolCall({ title: 'Run read_file', rawInput: { Path: '/x.png' } }, ['rerun'])).toEqual({ toolName: 'read_file', input: { Path: '/x.png' } })
    })
})

describe('isClientMcpCall', () => {
    it('approves the calls of the client servers, and nothing else', () => {
        expect(isClientMcpCall({ name: 'mcp_rerun_echo' })).toBe(true)
        expect(isClientMcpCall({ title: 'Run mcp_rerun_echo' })).toBe(true)
        expect(isClientMcpCall({ title: 'MCP Tool search' })).toBe(true)
        expect(isClientMcpCall({ name: 'call_mcp_tool' })).toBe(true)
        expect(isClientMcpCall({ name: 'run_command', title: 'Run ls' })).toBe(false)
        expect(isClientMcpCall({})).toBe(false)
    })
})

describe('isAgyFileRead', () => {
    it('knows the read_file of Antigravity by its name or its kind, and nothing else', () => {
        expect(isAgyFileRead({ name: 'read_file' })).toBe(true)
        expect(isAgyFileRead({ kind: 'read' })).toBe(true)
        expect(isAgyFileRead({ name: 'run_command', kind: 'execute' })).toBe(false)
        expect(isAgyFileRead({ name: 'mcp_rerun_echo', kind: 'other' })).toBe(false)
        expect(isAgyFileRead({})).toBe(false)
    })
})

describe('agyToolResult', () => {
    it('reads JSON back as JSON, text as text, and the content when there is no raw output', () => {
        expect(agyToolResult({ rawOutput: '{"a":1}' })).toEqual({ a: 1 })
        expect(agyToolResult({ rawOutput: 'plain' })).toBe('plain')
        expect(agyToolResult({ content: [{ type: 'content', content: { type: 'text', text: 'one' } }, { type: 'content', content: { type: 'image', data: '', mimeType: 'image/png' } }] })).toBe('one\n[image]')
        expect(agyToolResult({ rawOutput: { structured: true } })).toEqual({ structured: true })
    })
})

describe('agyUsage', () => {
    it('adds the cache reads to the input and keeps the thoughts inside the output', () => {
        expect(agyUsage({ inputTokens: 10, cachedReadTokens: 90, cachedWriteTokens: 5, outputTokens: 40, thoughtTokens: 15 })).toMatchObject({ inputTokens: { total: 105, noCache: 10, cacheRead: 90, cacheWrite: 5 }, outputTokens: { total: 40, text: 25, reasoning: 15 } })
        expect(agyUsage(undefined)).toMatchObject({ inputTokens: { total: undefined }, outputTokens: { total: undefined, text: undefined } })
    })
})

describe('agyFinishReason', () => {
    it('maps the stop reasons of a prompt', () => {
        expect(agyFinishReason('end_turn')).toEqual({ unified: 'stop', raw: 'end_turn' })
        expect(agyFinishReason('max_tokens')).toEqual({ unified: 'length', raw: 'max_tokens' })
        expect(agyFinishReason('cancelled')).toEqual({ unified: 'other', raw: 'cancelled' })
    })
})

describe('agyPromptBlocks', () => {
    const prompt = [
        { role: 'system', content: 'System.' },
        { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'file', mediaType: 'image/png', data: new Uint8Array([1, 2]) }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Looking' }, { type: 'tool-call', toolCallId: 't', toolName: 'mcp__rerun__fs_read', input: { path: 'a' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: 't', toolName: 'mcp__rerun__fs_read', output: { type: 'text', value: 'x'.repeat(3_000) } }] },
        { role: 'user', content: [{ type: 'text', text: 'And now?' }, { type: 'file', mediaType: 'image/jpeg', data: 'data:image/jpeg;base64,AAAA' }] },
    ] as unknown as Prompt

    it('sends a new session the turns before as text, then the message with its images', () => {
        const blocks = agyPromptBlocks(prompt, false)
        expect(blocks[0]).toMatchObject({ type: 'text' })
        const history = (blocks[0] as { text: string }).text
        expect(history.startsWith(HISTORY_HEADER)).toBe(true)
        expect(history).toContain('User: Look\n[image]')
        expect(history).toContain('[Tool call: mcp__rerun__fs_read({"path":"a"})]')
        expect(history).toContain(`[Tool result of mcp__rerun__fs_read: ${'x'.repeat(2_000)}…]`)
        expect(history).not.toContain('System.')
        expect(blocks.slice(1)).toEqual([
            { type: 'text', text: 'And now?' },
            { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' },
        ])
    })

    it('sends a resumed session the message alone', () => {
        expect(agyPromptBlocks(prompt, true)).toEqual([
            { type: 'text', text: 'And now?' },
            { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' },
        ])
    })

    it('never sends an empty prompt', () => {
        expect(agyPromptBlocks([] as unknown as Prompt, false)).toEqual([{ type: 'text', text: '(no message)' }])
    })

    it('reads the system messages of a call', () => {
        expect(promptSystem(prompt)).toBe('System.')
    })
})
