import { readFileSync } from 'node:fs'
import { MAX_MEMORY_CHARS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { RecalledMemory } from '../memory/store.js'
import { curationSchema, curatorModel, curatorPrompt } from './curator.js'

describe('curationSchema', () => {
    it('requires every property for strict structured output', () => {
        const schema = z.toJSONSchema(curationSchema) as { properties?: Record<string, unknown>; required?: string[] }
        expect(schema.required).toEqual(Object.keys(schema.properties ?? {}))
        expect(schema.required).toContain('obsoleteIds')
    })

    it('accepts an explicit empty obsolete id list', () => {
        expect(curationSchema.parse({ memories: [], obsoleteIds: [] })).toEqual({ memories: [], obsoleteIds: [] })
    })

    it('can only emit memory operations', () => {
        expect(Object.keys(curationSchema.shape)).toEqual(['memories', 'obsoleteIds'])
    })
})

// Capture is the user's call, through skill_propose and the row they accept in the chat. An edit
// reaching for a writer here would break at the import line rather than in production.
describe('the curator never writes a skill', () => {
    it('imports nothing from the skill loader and the Brain but their summaries', () => {
        const source = readFileSync(new URL('./curator.ts', import.meta.url), 'utf8')
        expect(source).not.toMatch(/writeSkill|writeSkillFolder|writeSkillFile|deleteSkill|applySkillProposal|skill_(create|update|edit|propose)/)
        expect(source).toMatch(/import type \{ SkillSummary \} from '\.\.\/skills\/loader\.js'/)
        expect(source).toMatch(/import \{ listUsableSkillSummaries \} from '\.\.\/skills\/brain\.js'/)
    })
})

const exchange = { exchanges: [{ user: 'Cale-toi sur ce post pour la longueur', assistant: 'Compris.' }] }

describe('curatorPrompt', () => {
    it('reads several turns at once', () => {
        const prompt = curatorPrompt({ exchanges: [{ user: 'I live in Lyon', assistant: 'Noted.' }, { user: 'My sister is called Inès', assistant: 'Noted too.' }], existing: [], skills: [] })
        expect(prompt).toContain('Review these exchanges')
        expect(prompt).toContain('User: I live in Lyon\n\nAssistant: Noted.\n\n---\n\nUser: My sister is called Inès')
    })

    it('routes how-to knowledge to a skill and forbids folding it into a memory', () => {
        const prompt = curatorPrompt({ ...exchange, existing: [], skills: [] })
        expect(prompt).toContain('Anything that says how the work is done belongs in a skill, not in memory')
        expect(prompt).toContain('never fold it into an existing memory through updateId')
        expect(prompt).toContain('Memory is the fallback for what no skill governs')
    })

    it('lists the skills that already govern the work', () => {
        const prompt = curatorPrompt({ ...exchange, existing: [], skills: [{ slug: 'write-like-clement', name: 'Write like Clement', description: 'His voice' }] })
        expect(prompt).toContain('These skills already govern how this coworker works')
        expect(prompt).toContain('- Write like Clement (slug: write-like-clement): His voice')
    })

    it('keeps the skill catalog bounded even when imported descriptions are large', () => {
        const skills = Array.from({ length: 100 }, (_, i) => ({ name: `Handbook ${i}`, slug: `handbook-${i}`, description: 'guide '.repeat(500) }))
        const prompt = curatorPrompt({ ...exchange, existing: [], skills })
        expect(prompt.length - curatorPrompt({ ...exchange, existing: [], skills: [] }).length).toBeLessThan(6500)
        expect(prompt).toContain('handbook-99')
    })

    it('says nothing about skills when the agent has none', () => {
        const prompt = curatorPrompt({ ...exchange, existing: [], skills: [] })
        expect(prompt).not.toContain('These skills already govern')
    })

    it('still offers the existing memories for an in-place update', () => {
        const existing: RecalledMemory[] = [{ id: 'mem-1', content: 'Il poste le samedi', kind: 'learned', tags: [], createdAt: '2026-09-15T00:00:00Z', strength: 1 }]
        const prompt = curatorPrompt({ ...exchange, existing, skills: [] })
        expect(prompt).toContain('- [mem-1] (learned) Il poste le samedi')
    })

    // A memory written before the cap (5 MB pasted in Knowledge) made every curation fail at the provider (RER-980).
    it('clips an existing memory longer than the cap', () => {
        const existing: RecalledMemory[] = [{ id: 'mem-1', content: 'a'.repeat(5_000_000), kind: 'note', tags: [], createdAt: '2026-09-15T00:00:00Z', strength: 1 }]
        const prompt = curatorPrompt({ ...exchange, existing, skills: [] })
        expect(prompt.length).toBeLessThan(2 * MAX_MEMORY_CHARS)
        expect(prompt).toContain(`… [${5_000_000 - MAX_MEMORY_CHARS} more characters not shown]`)
    })
})

describe('the model the curator runs on', () => {
    it('is the small model of the run’s own path', () => {
        expect(curatorModel('claude', 'claude-opus-5-5')).toBe('claude-haiku-5-5')
        expect(curatorModel('anthropic', 'claude-sonnet-5-5')).toBe('claude-haiku-5-5')
        expect(curatorModel('openrouter', 'anthropic/claude-sonnet-5.5')).toBe('anthropic/claude-haiku-5.5')
        expect(curatorModel('openrouter', 'openai/gpt-6-sol')).toBe('openai/gpt-6-luna')
        expect(curatorModel('rerun', 'rerun-max')).toBe('rerun-fast')
        expect(curatorModel('codex', 'gpt-6-sol')).toBe('gpt-6-luna')
    })

    it('stays the run’s own where no smaller one is known', () => {
        expect(curatorModel('openrouter', 'deepseek/deepseek-v4')).toBe('deepseek/deepseek-v4')
        expect(curatorModel('custom', 'qwen3:32b')).toBe('qwen3:32b')
    })
})
