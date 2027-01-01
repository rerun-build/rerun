import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const { generateObject } = vi.hoisted(() => ({ generateObject: vi.fn() }))
vi.mock('ai', () => ({ generateObject }))
vi.mock('@/lib/ai/openrouter', () => ({ openrouter: (model: string) => model }))

const { translateContent } = await import('./translate-content')

const translate = (options: { timeoutMs?: number; problem?: string } = {}) =>
    translateContent({
        tag: 'test',
        locale: 'fr',
        brief: language => `Translate to ${language}.`,
        rules: 'Keep the links.',
        schema: z.object({ title: z.string() }),
        content: { title: 'Hello' },
        timeoutMs: options.timeoutMs,
        problemOf: () => options.problem ?? null,
    })

beforeEach(() => {
    vi.restoreAllMocks()
    generateObject.mockReset().mockResolvedValue({ object: { title: 'Bonjour' } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('translateContent', () => {
    it('opens on the brief, closes on the rules, and sends the content as it is', async () => {
        expect(await translate()).toEqual({ title: 'Bonjour' })
        const { system, prompt } = generateObject.mock.calls[0][0] as { system: string; prompt: string }
        expect(system.startsWith('Translate to French.\n\n')).toBe(true)
        expect(system.endsWith('\n\nKeep the links.')).toBe(true)
        expect(JSON.parse(prompt)).toEqual({ title: 'Hello' })
    })

    it('gives the model two minutes, or what the caller asks for', async () => {
        const timeout = vi.spyOn(AbortSignal, 'timeout')
        await translate()
        await translate({ timeoutMs: 300_000 })
        expect(timeout.mock.calls).toEqual([[120_000], [300_000]])
    })

    it('drops a translation that does not hold, and one that failed', async () => {
        expect(await translate({ problem: 'links changed' })).toBeNull()
        generateObject.mockRejectedValueOnce(new Error('timed out'))
        expect(await translate()).toBeNull()
    })
})
