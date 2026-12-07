import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'fflate'
import type { ModelMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { estimateTokens, modelCharsPerToken } from './estimate.js'

// Real requests of a coworker session (`bench/tokens/calibration.ts`), with the prompt tokens the
// provider billed for each.
type Fixture = { model: string; systems: string[]; conversation: ModelMessage[]; samples: { messageCount: number; system: number; toolChars: number; promptTokens: number }[] }[]
const fixture = JSON.parse(new TextDecoder().decode(gunzipSync(readFileSync(resolve(import.meta.dirname, '__fixtures__/calibration.json.gz'))))) as Fixture

// The estimate decides when a conversation is compacted: one that counts short lets the history
// grow past the threshold, and past the price step of the model, before the first summary.
describe('the token estimate of a request', () => {
    for (const { model, systems, conversation, samples } of fixture) {
        it(`stays within 15 % of what ${model} counted`, () => {
            const ratios = samples.map(sample => estimateTokens(conversation.slice(0, sample.messageCount), systems[sample.system], sample.toolChars, modelCharsPerToken(model)) / sample.promptTokens)
            for (const ratio of ratios) expect(ratio).toBeGreaterThan(0.85)
            for (const ratio of ratios) expect(ratio).toBeLessThan(1.15)
        })
    }
})
