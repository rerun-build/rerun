import { tool } from 'ai'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { UNCHANGED_NOTE, withReadLedger } from './read-ledger.js'

const options = { toolCallId: 'c', messages: [] }

function files(content: Record<string, string>) {
    return {
        fs_read: tool({ description: 'read', inputSchema: z.object({ path: z.string() }), execute: async ({ path }) => content[path] ?? 'missing' }),
        web_fetch: tool({ description: 'fetch', inputSchema: z.object({ url: z.string() }), execute: async () => 'w'.repeat(1_000) }),
    }
}

describe('a file read again in the same run', () => {
    it('comes back as a note when nothing changed, whole when it did', async () => {
        const content = { 'notes/prices.md': `${'- item\n'.repeat(200)}- Rye loaf: 4.20 €` }
        const tools = withReadLedger(files(content), new Map())
        const read = () => tools.fs_read!.execute!({ path: 'notes/prices.md' }, options)
        expect(await read()).toBe(content['notes/prices.md'])
        expect(await read()).toBe(UNCHANGED_NOTE)
        content['notes/prices.md'] = content['notes/prices.md'].replace('4.20', '4.50')
        expect(await read()).toContain('4.50 €')
        expect(await read()).toBe(UNCHANGED_NOTE)
    })

    it('starts again after a summary clears the run’s ledger, and leaves other tools and short results alone', async () => {
        const ledger = new Map<string, string>()
        const content = { a: 'a'.repeat(1_000), b: 'short' }
        const tools = withReadLedger(files(content), ledger)
        await tools.fs_read!.execute!({ path: 'a' }, options)
        ledger.clear()
        expect(await tools.fs_read!.execute!({ path: 'a' }, options)).toBe(content.a)
        await tools.fs_read!.execute!({ path: 'b' }, options)
        expect(await tools.fs_read!.execute!({ path: 'b' }, options)).toBe('short')
        await tools.web_fetch!.execute!({ url: 'x' }, options)
        expect(await tools.web_fetch!.execute!({ url: 'x' }, options)).toBe('w'.repeat(1_000))
    })
})
