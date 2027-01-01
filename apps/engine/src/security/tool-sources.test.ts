import { describe, expect, it } from 'vitest'
import { untrustedSourceOf } from './tool-sources.js'

describe('untrustedSourceOf', () => {
    const sourceOf = untrustedSourceOf(new Map([['notion_search', 'notion']]))

    it('names the web tools and the tools of each MCP server', () => {
        expect(sourceOf('web_fetch', { url: 'https://x.com' })).toBe('web')
        expect(sourceOf('web_search')).toBe('web')
        expect(sourceOf('browser_navigate')).toBe('web')
        expect(sourceOf('browser_read_fields')).toBe('web')
        expect(sourceOf('browser_fill')).toBe('web')
        expect(sourceOf('task_run')).toBe('web')
        expect(sourceOf('notion_search', {})).toBe('mcp:notion')
        expect(sourceOf('mcp__linear__list_issues')).toBe('mcp:linear')
    })

    it('marks a saved page or a saved result read back from the workspace, and no other file', () => {
        expect(sourceOf('fs_read', { path: '.rerun/pages/news.com/a.served.html' })).toBe('web')
        expect(sourceOf('fs_read', { path: './.rerun/pages/news.com/a.served.html' })).toBe('web')
        expect(sourceOf('fs_read', { path: '.rerun/tool-results/notion_search-2026-12-02-abc123.txt' })).toBe('mcp:notion')
        expect(sourceOf('fs_read', { path: '.rerun/tool-results/db_query-2026-12-02-abc123.txt' })).toBeNull()
        expect(sourceOf('fs_read', { path: 'notes/clients.md' })).toBeNull()
    })

    it('marks a saved page whatever path reaches it', () => {
        for (const path of ['notes/../.rerun/pages/a.md', '.rerun//pages/a.md', '.rerun/./pages/a.md', '/data/agents/agent-1/workspace/.rerun/pages/a.md'])
            expect(sourceOf('fs_read', { path }), path).toBe('web')
        expect(sourceOf('fs_read', { path: 'notes/../.rerun/tool-results/notion_search-2026-12-02-abc123.txt' })).toBe('mcp:notion')
        expect(sourceOf('fs_read', { path: '.rerun/pages/../../notes/clients.md' })).toBeNull()
        expect(sourceOf('fs_read', { path: '../workspace/.rerun/pages/a.md' })).toBe('web')
        expect(sourceOf('fs_read', { path: '/data/agents/agent-1/workspace/.rerun/pages/x.com/.rerun/a.served.html' })).toBe('web')
        expect(sourceOf('fs_read', { path: '/home/me/.rerun/agents/agent-1/workspace/notes/clients.md' })).toBeNull()
    })

    it("marks a search inside the engine's saved pages and results, and a coworker's saved page read by the Chief of Staff", () => {
        for (const path of ['.rerun/pages', '.rerun/pages/news.com', '.rerun', '.rerun/tool-results', '/data/agents/agent-1/workspace/.rerun/pages'])
            expect(sourceOf('fs_search', { pattern: 'IBAN', path }), path).toBe('web')
        expect(sourceOf('fs_search', { pattern: 'IBAN', path: '.' })).toBeNull()
        expect(sourceOf('fs_search', { pattern: 'IBAN', path: 'notes' })).toBeNull()
        expect(sourceOf('fs_search', { pattern: 'IBAN', path: '../workspace/.rerun' })).toBe('web')
        expect(sourceOf('fs_search', { pattern: 'IBAN', path: '/home/me/.rerun/agents/agent-1/workspace' })).toBeNull()
        expect(sourceOf('fs_search', { pattern: 'IBAN', path: '/home/me/.rerun/agents/agent-1/workspace/.rerun/pages' })).toBe('web')
        expect(sourceOf('agent_files_read', { agent: '@sales', path: '.rerun/pages/a.md' })).toBe('web')
        expect(sourceOf('agent_files_search', { agent: '@sales', pattern: 'x', path: '.rerun/pages' })).toBe('web')
        expect(sourceOf('agent_files_read', { agent: '@sales', path: 'notes/clients.md' })).toBeNull()
    })

    it('leaves the tools of the workspace itself alone', () => {
        for (const name of ['memory_recall', 'db_query', 'skill_read', 'rerun_hub_service_search', 'shared_read', 'schedule_list', 'call_agent', 'paid_data']) expect(sourceOf(name, {})).toBeNull()
    })
})
