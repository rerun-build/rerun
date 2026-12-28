import { describe, expect, it } from 'vitest'
import { needsNudge, parseToolCalls, showable, toolResponse, toolsBlock } from './text-tools.js'

const NAMES = ['fs_write', 'fs_read', 'tool_search']

describe('parseToolCalls', () => {
    it('reads each block as a call, its YAML as the arguments, and the text before it', () => {
        const text = 'Let me check.\n```fs_read\npath: notes/todo.md\n```\n```fs_read\npath: notes/done.md\n```'
        const { calls, before, broken } = parseToolCalls(text, NAMES)
        expect(calls).toEqual([
            { toolName: 'fs_read', input: { path: 'notes/todo.md' } },
            { toolName: 'fs_read', input: { path: 'notes/done.md' } },
        ])
        expect(before).toBe('Let me check.\n')
        expect(broken).toEqual([])
    })

    it('takes a long body in a block scalar, nested fences and a front matter included', () => {
        const text = '```fs_write\npath: skills/report/SKILL.md\ncontent: |\n  ---\n  name: report\n  ---\n  ```bash\n  ls\n  ```\n```'
        const { calls } = parseToolCalls(text, NAMES)
        expect(calls[0]?.input).toEqual({ path: 'skills/report/SKILL.md', content: '---\nname: report\n---\n```bash\nls\n```\n' })
    })

    it('closes a block on three backticks with text stuck after them', () => {
        expect(parseToolCalls("```fs_read\npath: a.md\n```I can't say more", NAMES).calls).toEqual([{ toolName: 'fs_read', input: { path: 'a.md' } }])
    })

    it('drops a call written twice and leaves blocks of other languages alone', () => {
        const text = '```fs_read\npath: a.md\n```\n```fs_read\npath: a.md\n```\n```python\nprint(1)\n```'
        expect(parseToolCalls(text, NAMES).calls).toHaveLength(1)
    })

    it('marks as broken a block that echoes the template of the list', () => {
        expect(parseToolCalls('```fs_read\npath: <string>\n```', NAMES)).toMatchObject({ calls: [], broken: ['fs_read'] })
    })

    it('reads a JSON value on a line when the YAML does not parse', () => {
        expect(parseToolCalls('```tool_search\nquery: schedule: every monday\nlimit: 3\n```', NAMES).calls[0]?.input).toMatchObject({ limit: '3' })
    })

    it('reads a list on a line when the YAML around it does not parse', () => {
        expect(parseToolCalls('```tool_search\nquery: schedule: every monday\nids: [1, 2]\n```', NAMES).calls[0]?.input).toEqual({ query: 'schedule: every monday', ids: [1, 2] })
    })
})

describe('needsNudge', () => {
    it('nudges a reply that says it cannot, or announces an action without its block', () => {
        expect(needsNudge("I don't have access to your files.", [])).toBe(true)
        expect(needsNudge("I'll create the file now.", [])).toBe(true)
        expect(needsNudge('Je vais enregistrer cette info.', [])).toBe(true)
        expect(needsNudge('Here is the summary you asked for: three items.', [])).toBe(false)
        expect(needsNudge('Done.', ['fs_write'])).toBe(true)
    })

    it('takes a sentence of what a tool could not find as the answer once a tool answered', () => {
        expect(needsNudge("I couldn't find the March figures.", [], { afterTools: true })).toBe(false)
        expect(needsNudge("I'll create the file now.", [], { afterTools: true })).toBe(true)
        expect(needsNudge('Done.', ['fs_write'], { afterTools: true })).toBe(true)
    })
})

describe('what the model is sent', () => {
    it('lists every tool as a template, and says how to reach the others when tool_search is there', () => {
        const block = toolsBlock([{ name: 'fs_read', description: 'Read a file', inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Path in the workspace' } }, required: ['path'] } }, { name: 'tool_search', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } }], { firstMove: true })
        expect(block).toContain('```fs_read\npath: <string>  # Path in the workspace\n```\nRead a file')
        expect(block).toContain('query: <string, optional>')
        expect(block).toContain('found with tool_search')
        expect(block).toMatch(/must start with the tool block/)
        expect(block).not.toContain('<function_calls>')
    })

    it('marks a failed result so the model fixes its arguments', () => {
        expect(toolResponse('fs_read', { type: 'error-text', value: 'no such file' })).toBe('<tool_response name="fs_read" error="true">\nno such file\n</tool_response>')
    })

    it('shows the text before a block opens, never half a fence', () => {
        expect(showable('Here it is\n```fs_read\npath: a')).toBe('Here it is\n')
        expect(showable('Here it is\n``')).toBe('Here it is\n')
        expect(showable('Plain answer')).toBe('Plain answer')
    })
})
