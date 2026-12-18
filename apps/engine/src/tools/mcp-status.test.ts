import { describe, expect, it } from 'vitest'
import { MCP_TOOLS_KEPT } from '@rerun/contracts'
import { classifyProbe } from './mcp-status.js'

const connected = (tools: { name: string; title?: string; annotations?: { title?: string; readOnlyHint?: boolean; destructiveHint?: boolean } }[]) => ({ ok: true, transport: 'http' as const, toolNames: tools.map(tool => tool.name), tools })

describe('classifyProbe', () => {
    it('keeps each tool with its title and whether it only reads', () => {
        const status = classifyProbe('linear', connected([{ name: 'search_issues' }, { name: 'save_issue', title: 'Save an issue' }, { name: 'issue', annotations: { title: 'Read an issue', readOnlyHint: true } }, { name: 'get_or_wipe', annotations: { destructiveHint: true } }]))
        expect(status.tools).toEqual([
            { name: 'search_issues', reads: true },
            { name: 'save_issue', title: 'Save an issue', reads: false },
            { name: 'issue', title: 'Read an issue', reads: true },
            { name: 'get_or_wipe', reads: false },
        ])
    })

    it('keeps the first tools of a long list, and still counts them all', () => {
        const status = classifyProbe('big', connected(Array.from({ length: MCP_TOOLS_KEPT + 5 }, (_, at) => ({ name: `list_${at}` }))))
        expect(status.toolCount).toBe(MCP_TOOLS_KEPT + 5)
        expect(status.tools).toHaveLength(MCP_TOOLS_KEPT)
    })

    it('lists no tool for a server that refused', () => {
        expect(classifyProbe('down', { ok: false, transport: 'http', toolNames: [], tools: [], error: 'HTTP 401' }).tools).toBeUndefined()
    })
})
