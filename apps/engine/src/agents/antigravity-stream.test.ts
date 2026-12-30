import { describe, expect, it } from 'vitest'
import { agyFailureOf, agyToolCall, isAgyFileRead, isClientMcpCall, opensLikeAFailure } from './antigravity-stream.js'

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

describe('an account Google turned Antigravity off for', () => {
    const DISABLED = 'This service has been disabled in this account for violation of Terms of Service. If you believe this is an error, please contact support.'

    it.each([
        ['with its status', `PERMISSION_DENIED (code 403): ${DISABLED}`],
        ['after a warning sign', `⚠ API error: PERMISSION_DENIED (code 403): ${DISABLED}`],
        ['on its own', DISABLED],
        ['after a failed eligibility check', `Eligibility check failed: ${DISABLED} Verify your account to continue: https://accounts.google.com/signin/continue`],
    ])('holds the sentence back and reads a suspension %s', (_, text) => {
        expect(opensLikeAFailure(text)).toBe(true)
        expect(agyFailureOf(text)).toEqual({ kind: 'suspended' })
    })

    it('leaves another refused permission as the failure it is', () => {
        expect(agyFailureOf('PERMISSION_DENIED (code 403): Cloud Code API is not enabled.')).toEqual({ kind: 'other', text: 'PERMISSION_DENIED (code 403): Cloud Code API is not enabled.' })
    })

    it.each(['API errors in your code come from the missing token.', 'PERMISSION_DENIED means the service account lacks a role.'])('leaves an answer about an error alone: %s', text => {
        expect(opensLikeAFailure(text)).toBe(false)
        expect(agyFailureOf(text)).toBeNull()
    })

    it.each(['PERMISSION_DENIED', 'PERMISSION_DENIED (code', 'API error', 'API error: '])('holds back a first piece that stops inside the code: %s', piece => {
        expect(opensLikeAFailure(piece)).toBe(true)
    })
})
