import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PromptContext } from '../context.js'

const brand = vi.hoisted(() => ({ routines: true }))
vi.mock('../../../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../../../brand/brand.js')>()), boxHasRoutines: () => brand.routines }))

const { operatingNotesSection } = await import('./operating-notes.js')

const foremanNotes = () => operatingNotesSection({ kind: 'foreman', tools: {}, learns: false, callAgent: false, heldTools: [] } as unknown as PromptContext)

// RER-1706: an organization that switched routines off left the Chief of Staff told to set them up.
describe('the operating notes of the Chief of Staff', () => {
    beforeEach(() => {
        brand.routines = true
    })

    it('sets up routines, its own or a coworker\'s, while they are on', () => {
        expect(foremanNotes()).toContain('schedule_create makes one of your own')
    })

    it('keeps only its promises to come back while routines are off', () => {
        brand.routines = false
        const notes = foremanNotes()
        expect(notes).toContain('this workspace has no routines')
        expect(notes).toContain('create in the same turn a check-in with schedule_create')
        expect(notes).not.toContain('schedule_create makes one of your own')
    })
})
