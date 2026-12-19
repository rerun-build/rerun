import { describe, expect, it } from 'vitest'
import { HISTORY_HEADER, acpFinishReason, acpPromptBlocks, acpToolResult, acpUsage, promptSystem, type Prompt } from './stream.js'

describe('acpUsage', () => {
    it('adds the cache reads to the input and keeps the thoughts inside the output', () => {
        expect(acpUsage({ inputTokens: 10, cachedReadTokens: 90, cachedWriteTokens: 5, outputTokens: 40, thoughtTokens: 15 })).toMatchObject({ inputTokens: { total: 105, noCache: 10, cacheRead: 90, cacheWrite: 5 }, outputTokens: { total: 40, text: 25, reasoning: 15 } })
        expect(acpUsage(undefined)).toMatchObject({ inputTokens: { total: undefined }, outputTokens: { total: undefined, text: undefined } })
    })
})

describe('acpFinishReason', () => {
    it('maps the stop reasons of a prompt', () => {
        expect(acpFinishReason('end_turn')).toEqual({ unified: 'stop', raw: 'end_turn' })
        expect(acpFinishReason('max_tokens')).toEqual({ unified: 'length', raw: 'max_tokens' })
        expect(acpFinishReason('cancelled')).toEqual({ unified: 'other', raw: 'cancelled' })
    })
})

describe('acpPromptBlocks', () => {
    const prompt = [
        { role: 'system', content: 'System.' },
        { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'file', mediaType: 'image/png', data: new Uint8Array([1, 2]) }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Looking' }, { type: 'tool-call', toolCallId: 't', toolName: 'mcp__rerun__fs_read', input: { path: 'a' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: 't', toolName: 'mcp__rerun__fs_read', output: { type: 'text', value: 'x'.repeat(3_000) } }] },
        { role: 'user', content: [{ type: 'text', text: 'And now?' }, { type: 'file', mediaType: 'image/jpeg', data: 'data:image/jpeg;base64,AAAA' }] },
    ] as unknown as Prompt

    it('sends a new session the turns before as text, then the message with its images', () => {
        const blocks = acpPromptBlocks(prompt, false)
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
        expect(acpPromptBlocks(prompt, true)).toEqual([
            { type: 'text', text: 'And now?' },
            { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' },
        ])
    })

    it('never sends an empty prompt', () => {
        expect(acpPromptBlocks([] as unknown as Prompt, false)).toEqual([{ type: 'text', text: '(no message)' }])
    })

    it('reads the system messages of a call', () => {
        expect(promptSystem(prompt)).toBe('System.')
    })
})

describe('acpToolResult', () => {
    it('reads JSON back as JSON, text as text, and the content when there is no raw output', () => {
        expect(acpToolResult({ rawOutput: '{"a":1}' })).toEqual({ a: 1 })
        expect(acpToolResult({ rawOutput: 'plain' })).toBe('plain')
        expect(acpToolResult({ content: [{ type: 'content', content: { type: 'text', text: 'one' } }, { type: 'content', content: { type: 'image', data: '', mimeType: 'image/png' } }] })).toBe('one\n[image]')
        expect(acpToolResult({ rawOutput: { structured: true } })).toEqual({ structured: true })
    })
})
