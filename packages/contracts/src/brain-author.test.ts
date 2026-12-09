import { describe, expect, it } from 'vitest'
import { brainRoutineAuthor, parseBrainAuthor } from './brain.js'

describe('who wrote an item of the Brain', () => {
    it('reads every form the engine stores', () => {
        expect(parseBrainAuthor('seed')).toEqual({ kind: 'seed' })
        expect(parseBrainAuthor('user:theo@acme.com')).toEqual({ kind: 'user', email: 'theo@acme.com' })
        expect(parseBrainAuthor('agent:foreman')).toEqual({ kind: 'agent', handle: 'foreman' })
        expect(parseBrainAuthor('routine:ada:Weekly export: Mondays')).toEqual({ kind: 'routine', handle: 'ada', routine: 'Weekly export: Mondays' })
        expect(parseBrainAuthor('routine:ada')).toEqual({ kind: 'other', text: 'routine:ada' })
        expect(parseBrainAuthor('someone')).toEqual({ kind: 'other', text: 'someone' })
    })

    it('writes a routine as its coworker and its name, within the author length', () => {
        expect(brainRoutineAuthor('ada', '  Weekly export ')).toBe('routine:ada:Weekly export')
        expect(brainRoutineAuthor('ada', 'x'.repeat(200))).toHaveLength(120)
    })
})
