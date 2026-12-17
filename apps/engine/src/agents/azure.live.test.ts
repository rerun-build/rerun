// Against a real Microsoft Azure AI Foundry resource: skipped unless `RERUN_LIVE=1`, `AZURE_LIVE_HOST`
// names the resource (`https://<resource>.services.ai.azure.com`), `AZURE_LIVE_KEY` holds its key and
// `AZURE_LIVE_DEPLOYMENTS` lists deployments to run (`gpt-5.4-mini,grok-4.6`, a Claude one when the
// subscription has quota). Each is probed first, as a connection typed by hand is:
//
//   RERUN_LIVE=1 AZURE_LIVE_HOST=… AZURE_LIVE_KEY=… AZURE_LIVE_DEPLOYMENTS=gpt-5.4-mini pnpm --filter rerun-engine exec vitest run src/agents/azure.live.test.ts
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import type { LoadedAgent } from './types.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-azure-live-'))

const { describe, expect, it } = await import('vitest')
const { generateText, stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { agentConfigSchema, connectionConfigSchema, reasoningEffortsOf } = await import('@rerun/contracts')
const { probeAzureDeployment } = await import('../connections/azure-deployments.js')
const { modelFor, resolveModel } = await import('./providers.js')
const { generateStructured } = await import('./structured.js')
const { effortProviderOptions, mergeProviderOptions, reasoningProviderOptions } = await import('./reasoning.js')

type AzureDeployment = import('@rerun/contracts').AzureDeployment

const HOST = process.env.AZURE_LIVE_HOST ?? ''
const KEY = process.env.AZURE_LIVE_KEY ?? ''
const DEPLOYMENTS = (process.env.AZURE_LIVE_DEPLOYMENTS ?? '').split(',').filter(Boolean)
const LIVE = process.env.RERUN_LIVE === '1' && !!HOST && !!KEY && DEPLOYMENTS.length > 0

async function agentOn(deployment: string) {
    const probed: AzureDeployment = await probeAzureDeployment(HOST, KEY, deployment)
    const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: [deployment], azure: { deployments: { [deployment]: probed } }, createdAt: new Date().toISOString() })
    const resolved = { connection: { id: 'azure-live', config, env: { AZURE_API_KEY: KEY } }, provider: 'azure' as const, model: deployment }
    return { id: 'live', config: agentConfigSchema.parse({ name: 'live', provider: 'azure', model: deployment }), soul: '', install: '', env: {}, resolved } as unknown as LoadedAgent
}

function red(size = 64): Buffer {
    const chunk = (type: string, data: Buffer) => {
        const length = Buffer.alloc(4)
        length.writeUInt32BE(data.length)
        const typed = Buffer.concat([Buffer.from(type), data])
        const crc = Buffer.alloc(4)
        crc.writeUInt32BE(crc32(typed))
        return Buffer.concat([length, typed, crc])
    }
    const header = Buffer.alloc(13)
    header.writeUInt32BE(size, 0)
    header.writeUInt32BE(size, 4)
    header[8] = 8
    header[9] = 2
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [220, 20, 20]).flat())])
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))])
}

// Skipped, the suite still has to exist with no deployment named.
describe.skipIf(!LIVE).each(LIVE ? DEPLOYMENTS : ['none'])('Azure deployment %s, live', deployment => {
    it('runs a tool loop with parallel calls, at its lightest effort', async () => {
        const agent = await agentOn(deployment)
        const effort = reasoningEffortsOf('azure', deployment)[0] ?? null
        const result = streamText({
            model: resolveModel(agent).model,
            prompt: 'Call get_weather for Paris and for Lyon, then add_numbers with the two temperatures, then answer in one sentence.',
            tools: {
                get_weather: tool({ description: 'Weather for a city', inputSchema: z.object({ city: z.string() }), execute: async ({ city }) => ({ city, tempC: city === 'Paris' ? 11 : 14 }) }),
                add_numbers: tool({ description: 'Add two numbers', inputSchema: z.object({ a: z.number(), b: z.number() }), execute: async ({ a, b }) => a + b }),
            },
            stopWhen: stepCountIs(6),
            providerOptions: mergeProviderOptions(reasoningProviderOptions('azure', deployment), effortProviderOptions('azure', effort, deployment)),
        })
        expect(await result.text).toMatch(/25/)
    }, 240_000)

    it('sees an image', async () => {
        const agent = await agentOn(deployment)
        const { text } = await generateText({ model: resolveModel(agent).model, messages: [{ role: 'user', content: [{ type: 'text', text: 'What single color fills this image? One word.' }, { type: 'image', image: red(), mediaType: 'image/png' }] }] })
        expect(text.toLowerCase()).toContain('red')
    }, 240_000)

    it('answers a structured one-shot call', async () => {
        const agent = await agentOn(deployment)
        const output = await generateStructured({ model: modelFor(agent), prompt: 'The invoice 4821 of Globex is due on 15 January 2027 for 1250 EUR. Extract it.', schema: z.object({ client: z.string(), amount: z.number() }) })
        expect(output).toMatchObject({ client: expect.stringMatching(/globex/i), amount: 1250 })
    }, 240_000)
})

describe.skipIf(!LIVE)('Azure refusals, live', () => {
    function agentWith(deployment: string, format: AzureDeployment['format'], key: string) {
        const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: [deployment], azure: { deployments: { [deployment]: { format } } }, createdAt: new Date().toISOString() })
        const resolved = { connection: { id: 'azure-live-refusals', config, env: { AZURE_API_KEY: key } }, provider: 'azure' as const, model: deployment }
        return { id: 'live', config: agentConfigSchema.parse({ name: 'live', provider: 'azure', model: deployment }), soul: '', install: '', env: {}, resolved } as unknown as LoadedAgent
    }

    async function refusal(deployment: string, format: AzureDeployment['format'], key = KEY): Promise<string> {
        try {
            await generateText({ model: resolveModel(agentWith(deployment, format, key)).model, prompt: 'Say OK', maxRetries: 0 })
        } catch (error) {
            return String((error as Error).message)
        }
        return 'no refusal'
    }

    it('turns away a wrong key in both formats', async () => {
        expect(await refusal(DEPLOYMENTS[0]!, 'openai', 'not-the-key')).toContain('Azure refused the key of this resource')
        expect(await refusal('claude-sonnet-5-5', 'anthropic', 'not-the-key')).toContain('Azure refused the key of this resource')
    }, 60_000)

    it('names a deployment the resource does not have, in both formats', async () => {
        expect(await refusal('no-such-deployment', 'openai')).toContain('Azure resource has no deployment `no-such-deployment`')
        expect(await refusal('claude-not-deployed', 'anthropic')).toContain('Azure resource has no deployment `claude-not-deployed`')
    }, 60_000)
})
