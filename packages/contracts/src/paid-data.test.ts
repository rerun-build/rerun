import { describe, expect, it } from 'vitest'
import { billedMicrosOf, estimatePaidDataProviderCost, paidCallCostMicros, paidDataCapabilityDoc, paidDataEntry, paidDataRouteMaxCostUsd, paidGeneration, parsePaidDataParams, PAID_DATA_ROUTE_MAX_COST_FACTOR, readSpendQuote, usdToMicros } from './paid-data.js'

const rowPrice = paidDataEntry('people.search').unitCostMicros
const callPrice = paidDataEntry('people.email.find').unitCostMicros

describe('estimatePaidDataProviderCost', () => {
    it('prices a search per row it asks for, ten rows when it names none', () => {
        expect(estimatePaidDataProviderCost({ calls: [{ capability: 'people.search', count: 2, limit: 25 }] })).toEqual({
            totalMicros: 50 * rowPrice,
            lines: [{ capability: 'people.search', count: 2, units: 50, micros: 50 * rowPrice }],
        })
        expect(estimatePaidDataProviderCost({ calls: [{ capability: 'people.search', count: 3 }] }).lines[0]).toMatchObject({ units: 30, micros: 30 * rowPrice })
    })

    it('prices a call per call', () => {
        expect(estimatePaidDataProviderCost({ calls: [{ capability: 'people.email.find', count: 4 }] }).lines[0]).toEqual({ capability: 'people.email.find', count: 4, units: 4, micros: 4 * callPrice })
    })

    it('counts the shots of a video and prices their seconds at the resolution asked', () => {
        const at720 = estimatePaidDataProviderCost({ calls: [{ capability: 'video.generate', count: 2, seconds: 6, resolution: '720p' }] }).lines[0]!
        const at1080 = estimatePaidDataProviderCost({ calls: [{ capability: 'video.generate', count: 2, seconds: 6, resolution: '1080p' }] }).lines[0]!
        expect(at720).toMatchObject({ count: 2, units: 2, micros: 2 * 6 * paidDataEntry('video.generate').unitCostMicros })
        expect(at1080.micros).toBe(2 * at720.micros)
        const defaultLength = estimatePaidDataProviderCost({ calls: [{ capability: 'video.generate', count: 1 }] }).lines[0]!
        expect(defaultLength.micros).toBe(paidDataEntry('video.generate').generate!.defaultSeconds! * paidDataEntry('video.generate').unitCostMicros)
    })

    it('prices a GPT image at the quality asked, medium when it names none', () => {
        const priced = (quality?: 'low' | 'medium' | 'high') => estimatePaidDataProviderCost({ calls: [{ capability: 'image.gpt.generate', count: 2, quality }] }).lines[0]!
        expect(priced('low')).toMatchObject({ count: 2, units: 2, micros: 2 * 12_000 })
        expect(priced('high').micros).toBe(2 * 128_000)
        expect(priced().micros).toBe(2 * paidDataEntry('image.gpt.generate').unitCostMicros)
        expect(priced('medium').micros).toBe(priced().micros)
    })

    it('applies the multiplier per line, rounded to the micro, and sums the lines', () => {
        const estimate = estimatePaidDataProviderCost({ calls: [{ capability: 'people.search', count: 1, limit: 1 }, { capability: 'people.email.find', count: 1 }] }, 1.333)
        expect(estimate.lines.map(line => line.micros)).toEqual([Math.round(rowPrice * 1.333), Math.round(callPrice * 1.333)])
        expect(estimate.totalMicros).toBe(estimate.lines[0]!.micros + estimate.lines[1]!.micros)
    })
})

describe('the cost of one call', () => {
    it('is the catalog cost of its units, times the multiplier', () => {
        expect(paidCallCostMicros('people.search', { limit: 5 }, 2)).toBe(5 * rowPrice * 2)
        expect(paidCallCostMicros('people.email.find', {})).toBe(callPrice)
    })

    it('caps what Treg may charge at a factor of the catalog cost, in dollars', () => {
        expect(paidDataRouteMaxCostUsd('people.search', {})).toBe((10 * rowPrice * PAID_DATA_ROUTE_MAX_COST_FACTOR) / 1_000_000)
        expect(usdToMicros(0.25)).toBe(250_000)
    })

    it('caps a GPT image at the price of the quality it asks', () => {
        expect(paidCallCostMicros('image.gpt.generate', { quality: 'high' })).toBe(128_000)
        expect(paidDataRouteMaxCostUsd('image.gpt.generate', { quality: 'low' })).toBe((12_000 * PAID_DATA_ROUTE_MAX_COST_FACTOR) / 1_000_000)
    })
})

describe('a GPT image', () => {
    const parse = (params: Record<string, unknown>) => parsePaidDataParams('image.gpt.generate', params)

    it('asks Replicate for one PNG, with the defaults filled in', () => {
        const parsed = parse({ prompt: 'A menu that reads "Brunch 12 €"', input_images: ['https://cdn.example.com/logo.png'] })
        expect(parsed.ok && paidGeneration('image.gpt.generate')!.body(parsed.params)).toEqual({
            input: { prompt: 'A menu that reads "Brunch 12 €"', quality: 'medium', aspect_ratio: '1:1', input_images: ['https://cdn.example.com/logo.png'], background: 'auto', number_of_images: 1, output_format: 'png' },
        })
    })

    it('refuses a quality past high, several images and an image that is not a link', () => {
        expect(parse({ prompt: 'a logo', quality: 'max' }).ok).toBe(false)
        expect(parse({ prompt: 'a logo', number_of_images: 4 }).ok).toBe(false)
        expect(parse({ prompt: 'a logo', input_images: ['logo.png'] }).ok).toBe(false)
    })

    it('says its price is the one of the default quality', () => {
        expect(paidDataCapabilityDoc('image.gpt.generate', 1)).toMatch(/Billed per file made, about .+ each at the default settings/)
        expect(paidDataCapabilityDoc('image.generate', 1)).not.toContain('at the default settings')
    })
})

describe('readSpendQuote', () => {
    it('reads a quote back from its stored tool output', () => {
        const quote = { totalMicros: 300, creditLeftMicros: 1_000, lines: [{ capability: 'people.search', count: 1, units: 10, micros: 300 }] }
        expect(readSpendQuote({ quote })).toEqual(quote)
        expect(readSpendQuote({ type: 'json', value: { quote } })).toEqual(quote)
    })

    it('reads a line stored before capabilities by its tool, and counts its units when it has no count', () => {
        expect(readSpendQuote({ quote: { totalMicros: 90, lines: [{ tool: 'leads_email_find', units: 3, micros: 90 }] } })).toEqual({
            totalMicros: 90,
            creditLeftMicros: 0,
            lines: [{ capability: 'people.email.find', count: 3, units: 3, micros: 90 }],
        })
    })

    it('drops a line it cannot read and refuses an output with no quote', () => {
        expect(readSpendQuote({ quote: { totalMicros: 10, lines: [{ tool: 'unknown', units: 1, micros: 10 }, { capability: 'people.search', units: -1, micros: 10 }] } })?.lines).toEqual([])
        expect(readSpendQuote({ quote: { lines: [] } })).toBeNull()
        expect(readSpendQuote(null)).toBeNull()
        expect(readSpendQuote('quote')).toBeNull()
    })
})

describe('billedMicrosOf', () => {
    it('reads what a call billed, zero when it says nothing valid', () => {
        expect(billedMicrosOf({ billedMicros: 1_200 })).toBe(1_200)
        expect(billedMicrosOf({ type: 'json', value: { billedMicros: 40 } })).toBe(40)
        expect(billedMicrosOf({ billedMicros: -5 })).toBe(0)
        expect(billedMicrosOf(undefined)).toBe(0)
    })
})

describe('parsePaidDataParams', () => {
    const search = (limit: unknown) => parsePaidDataParams('people.search', { q: 'schools', limit })

    it('reads a number written as text', () => {
        expect(search('5')).toEqual({ ok: true, params: { q: 'schools', limit: 5 } })
    })

    it('still refuses what is not a number, or one out of bounds', () => {
        expect(search('abc').ok).toBe(false)
        expect(search('500').ok).toBe(false)
    })

    it('reads a duration written as text among the ones a video takes', () => {
        const video = (duration: unknown) => parsePaidDataParams('video.sound.generate', { prompt: 'A cat', duration })
        expect(video('8')).toMatchObject({ ok: true, params: { duration: 8 } })
        expect(video('5').ok).toBe(false)
    })
})
