import { describe, expect, it } from 'vitest'
import catalogFixture from './__fixtures__/catalog-swedencentral.json'
import usagesFixture from './__fixtures__/usages-swedencentral.json'
import type { ArmCatalogModel, AzureUsage } from './arm'
import { AZURE_RECOMMENDED_MODEL, azureOffer } from './offer'

// A new pay-as-you-go subscription in Sweden Central, as Azure answered on 17/12/2026.
const catalog = (catalogFixture.value as unknown as { model: ArmCatalogModel }[]).map(entry => entry.model)
const usages: AzureUsage[] = usagesFixture.value.map(usage => ({ name: usage.name.value, current: usage.currentValue, limit: usage.limit }))
// What the subscription had left before its first deployment of GPT-5.4 mini took all of it.
const fresh = usages.map(usage => (usage.name === 'OpenAI.DataZoneStandard.gpt-5.4-mini' ? { ...usage, current: 0 } : usage))

describe('azureOffer', () => {
    const offer = azureOffer(catalog, fresh)
    const byName = (name: string) => offer.find(model => model.model === name)

    it('puts GPT-5.4 mini first, in the EU Data Zone, with all its quota', () => {
        expect(offer[0]).toMatchObject({ model: AZURE_RECOMMENDED_MODEL, format: 'OpenAI', sku: 'DataZoneStandard', capacity: 200, available: true, anyRegion: false })
    })

    it('offers chat models only', () => {
        const names = offer.map(model => model.model)
        expect(names).not.toContain('gpt-4o-transcribe')
        expect(names).not.toContain('MAI-Image-2.7')
        expect(names).not.toContain('text-embedding-3-large')
        expect(names).not.toContain('Cohere-command-a-plus-05-2026')
    })

    it('greys what a new subscription has no quota for, GPT-6.x and Claude among them', () => {
        expect(byName('gpt-6.2-sol')).toMatchObject({ available: false, capacity: 0 })
        expect(byName('claude-sonnet-5-5')).toMatchObject({ available: false, partner: true })
    })

    it('runs Claude in Global only, on the version Azure hosts itself', () => {
        expect(byName('claude-sonnet-5-5')).toMatchObject({ sku: 'GlobalStandard', anyRegion: true, version: '2' })
    })

    it('offers the other publishers what their quota allows', () => {
        expect(byName('grok-4.6')).toMatchObject({ format: 'xAI', sku: 'GlobalStandard', available: false })
        expect(byName('DeepSeek-V4-Pro')).toMatchObject({ available: true, capacity: 20 })
        expect(byName('MAI-Thinking-1')).toMatchObject({ format: 'Microsoft', available: true })
    })

    it('marks the models the resource already runs', () => {
        const reused = azureOffer(catalog, usages, [{ name: 'gpt-5.4-mini', model: 'gpt-5.4-mini', format: 'OpenAI', version: '2026-03-17', sku: 'DataZoneStandard', capacity: 200, provisioningState: 'Succeeded' }])
        expect(reused.find(model => model.model === 'gpt-5.4-mini')).toMatchObject({ deployed: true, available: false })
    })
})
