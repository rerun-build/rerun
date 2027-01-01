import { describe, expect, it } from 'vitest'
import type { ToolCopy } from './chat-tool-display.js'
import { activityOfDoing, doingOfTool, holdActivities, runDoingSchema, takeLivePhase } from './run-doing.js'

const tools: ToolCopy = key => key
const copy = { tools, thinking: 'Thinking', writing: 'Writing', runningTool: (tool: string) => `Running ${tool}` }

describe('doingOfTool', () => {
    it.each([
        ['fs_read', { path: 'clients/acme/contract.pdf' }],
        ['shell_exec', { command: 'cat /home/acme/secret.env' }],
        ['web_search', { query: 'acme lawsuit' }],
        ['web_fetch', { url: 'https://acme.test/?token=abc' }],
    ])('says nothing of what %s was given', (tool, input) => {
        expect(doingOfTool(tool, input)).toEqual({ phase: 'tool', tool })
    })

    it('keeps only the program of a command run on a computer', () => {
        expect(doingOfTool('mcp__rerun__remote_exec', { computer: '#Studio-PC', command: '/usr/bin/ffmpeg -i secret.mov out.mp4' })).toEqual({ phase: 'tool', tool: 'remote_exec', input: { computer: '#Studio-PC', command: 'ffmpeg' } })
    })

    it('drops a value too long to be a name', () => {
        expect(doingOfTool('remote_exec', { command: 'x'.repeat(500) })).toEqual({ phase: 'tool', tool: 'remote_exec' })
    })

    it('shows a question put to the person as thinking', () => {
        expect(doingOfTool('ask_user', { question: 'Which one?' })).toEqual({ phase: 'thinking' })
    })

    it('gives an answer its own schema reads', () => {
        const doing = doingOfTool('remote_exec', { computer: 'studio', command: 'ls' })
        expect(runDoingSchema.parse(doing)).toEqual(doing)
    })
})

describe('activityOfDoing', () => {
    it('names the gesture and the words of each phase', () => {
        expect(activityOfDoing({ phase: 'thinking' }, copy)).toEqual({ act: 'thinking', label: 'Thinking' })
        expect(activityOfDoing({ phase: 'writing' }, copy)).toEqual({ act: 'writing', label: 'Writing' })
        expect(activityOfDoing({ phase: 'tool', tool: 'web_search' }, copy).act).toBe('searching')
    })

    it('says a tool it has no words for by its name', () => {
        expect(activityOfDoing({ phase: 'tool', tool: 'acme_frobnicate' }, copy).label).toMatch(/^Running /)
    })
})

describe('holdActivities', () => {
    const one = { threadId: 't1', doing: { phase: 'writing' as const } }
    const two = { threadId: 't2', doing: { phase: 'thinking' as const } }

    it('keeps a thread that left the answer for one more answer', () => {
        const once = holdActivities([one, two], { activities: [two] })
        expect(once).toEqual([two, { ...one, missed: true }])
        expect(holdActivities(once, { activities: [two] })).toEqual([two])
    })

    it('takes the new answer of a thread that came back', () => {
        const once = holdActivities([one], null)
        expect(holdActivities(once, { activities: [one] })).toEqual([one])
    })

    it('answers the same list when nothing changed', () => {
        const held = [one]
        expect(holdActivities(held, { activities: [{ ...one }] })).toBe(held)
    })
})

describe('takeLivePhase', () => {
    it('keeps up to four conversations a quarter apart, and gives a place back', () => {
        const cards = ['a', 'b', 'c', 'd'].map(takeLivePhase)
        expect(cards.map(card => card.phase)).toEqual([0, 0.5, 0.25, 0.75])

        cards[1]!.release()
        const next = takeLivePhase('e')
        expect(next.phase).toBe(0.5)

        for (const card of [cards[0]!, cards[2]!, cards[3]!, next]) card.release()
        const alone = takeLivePhase('f')
        expect(alone.phase).toBe(0)
        alone.release()
    })

    it('gives one place to a conversation drawn on two screens, until its last card goes', () => {
        const [under, other, above] = ['a', 'b', 'a'].map(takeLivePhase)
        expect(above!.phase).toBe(under!.phase)

        under!.release()
        const next = takeLivePhase('c')
        expect([above!.phase, other!.phase, next.phase]).toEqual([0, 0.5, 0.25])
        for (const card of [above!, other!, next]) card.release()
    })
})
