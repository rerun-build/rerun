import { describe, expect, it } from 'vitest'
import { appDefinition, linkupApp, linkupPlatforms, linkupSlugs } from './registry'
import { APP_SLUGS } from './types'

describe('paid app registry', () => {
    it('lists the Linkup apps and their platforms', () => {
        expect(linkupSlugs()).toEqual(['linkedin', 'whatsapp'])
        expect(linkupPlatforms()).toEqual(['linkedin', 'whatsapp'])
    })

    it('gives every app what the socle needs, whoever provides it', () => {
        for (const slug of APP_SLUGS) {
            const app = appDefinition(slug)
            expect(app.slug).toBe(slug)
            expect(typeof app.deleteProviderAccount).toBe('function')
        }
    })

    it.each([
        ['linkedin', 'invitation'],
        ['whatsapp', 'message'],
        ['slack', 'post'],
        ['telegram', 'send'],
    ] as const)('notes that %s is past its pace without giving an order, which the screening would withhold', (slug, action) => {
        const notice = appDefinition(slug).quotaNotice(action, [5000, 5000])!
        expect(notice).toContain('This call went through.')
        expect(notice).toContain('5000 today')
        expect(notice).not.toMatch(/\b(tell|let them|check you|keep doing|go on only|never refuse|offer it|stop)\b/i)
    })

    it('hands out the Linkup part of a Linkup app only', () => {
        expect(linkupApp('whatsapp').platform).toBe('whatsapp')
        expect(linkupApp('linkedin').webhookEvents.length).toBeGreaterThan(0)
    })
})
