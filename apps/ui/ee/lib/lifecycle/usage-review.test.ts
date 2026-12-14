import { describe, expect, it } from 'vitest'
import { usageHighlightOf, type UsageFacts } from './usage-review'

const facts = (overrides: Partial<UsageFacts> = {}): UsageFacts => ({ diskShare: 0.4, storageOffered: true, appsOffered: true, linkedinSlots: 0, whatsappSlots: 0, ...overrides })

describe('usageHighlightOf', () => {
    it('puts storage forward once the disk is past 70%', () => {
        expect(usageHighlightOf(facts({ diskShare: 0.71 }))).toBe('storage')
        expect(usageHighlightOf(facts({ diskShare: 0.7 }))).toBe('linkedin')
    })

    it('leaves storage out when the disk is unknown or storage is not sold', () => {
        expect(usageHighlightOf(facts({ diskShare: null }))).toBe('linkedin')
        expect(usageHighlightOf(facts({ diskShare: 0.9, storageOffered: false }))).toBe('linkedin')
    })

    it('then the paid app the workspace has no slot of, LinkedIn first', () => {
        expect(usageHighlightOf(facts({ linkedinSlots: 1 }))).toBe('whatsapp')
        expect(usageHighlightOf(facts({ linkedinSlots: 1, whatsappSlots: 2 }))).toBeNull()
        expect(usageHighlightOf(facts({ appsOffered: false }))).toBeNull()
    })
})
