// Against a real Kimi Code plan, through the real Kimi Code CLI: skipped unless `RERUN_LIVE=1` and
// `KIMI_LIVE_HOME` names the KIMI_CODE_HOME of a signed-in `kimi` (its `credentials/kimi-code-env-*.json`).
// The refresh token is copied into a connection of its own, the way a sign-in leaves it, and every turn
// spends a little of the plan. The token turns at each refresh and serves once: the one the CLI holds
// at the end is written back to the home it came from, which stays signed in.
//
//   RERUN_LIVE=1 KIMI_LIVE_HOME=/path/to/home pnpm --filter rerun-engine exec vitest run src/agents/kimi.live.test.ts
//
// Run it before moving the kimi pin of cli-pins.json: Kimi can cut a version it no longer serves.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-kimi-live-'))

const { afterAll, describe, expect, it } = await import('vitest')
const { writeListedModels } = await import('./__fixtures__/live-models.js')
const { generateText, stepCountIs, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { connectionConfigSchema, DEFAULT_CONNECTION_MODELS, KIMI_MODEL_NOT_IN_PLAN } = await import('@rerun/contracts')
const { connectionConfigPath, connectionDir, connectionEnvPath, kimiHomeDir } = await import('../config/paths.js')
const { getConnection } = await import('../connections/registry.js')
const { kimiCredentialsPath, parseKimiTokenFile } = await import('../connections/kimi-auth.js')
const { writeEnvFile } = await import('../lib/env-file.js')
const { kimiLanguageModel } = await import('./kimi.js')
const { stopAllAcpHosts } = await import('./acp/cli-host.js')
const { generateStructured } = await import('./structured.js')

const HOME = process.env.KIMI_LIVE_HOME ?? ''
const TOKEN = kimiCredentialsPath(HOME)
const LIVE = process.env.RERUN_LIVE === '1' && HOME.length > 0 && existsSync(TOKEN)
const ID = 'kimi-live'

async function connection() {
    if (!existsSync(connectionDir(ID))) {
        const token = parseKimiTokenFile(readFileSync(TOKEN, 'utf8'))!
        mkdirSync(connectionDir(ID), { recursive: true })
        writeFileSync(connectionConfigPath(ID), JSON.stringify(connectionConfigSchema.parse({ name: 'Kimi', provider: 'kimi', models: DEFAULT_CONNECTION_MODELS.kimi, createdAt: new Date().toISOString() })))
        await writeEnvFile(connectionEnvPath(ID), { KIMI_OAUTH_REFRESH_TOKEN: token.refreshToken, KIMI_REGION: 'global' })
    }
    return getConnection(ID)
}

afterAll(async () => {
    writeListedModels(ID)
    await stopAllAcpHosts()
    const held = kimiCredentialsPath(kimiHomeDir(ID))
    if (LIVE && existsSync(held)) copyFileSync(held, TOKEN)
})

// A square of one colour, as a PNG a model reads.
function solidPng(r: number, g: number, b: number, size = 32): Buffer {
    const crcTable = Array.from({ length: 256 }, (_, n) => {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        return c >>> 0
    })
    const crc = (bytes: Buffer) => {
        let c = 0xffffffff
        for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8)
        return (c ^ 0xffffffff) >>> 0
    }
    const chunk = (type: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(type), data])
        const length = Buffer.alloc(4)
        length.writeUInt32BE(data.length)
        const sum = Buffer.alloc(4)
        sum.writeUInt32BE(crc(body))
        return Buffer.concat([length, body, sum])
    }
    const header = Buffer.alloc(13)
    header.writeUInt32BE(size, 0)
    header.writeUInt32BE(size, 4)
    header.set([8, 2, 0, 0, 0], 8)
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())])
    const pixels = deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))])
}

describe.skipIf(!LIVE)('Kimi Code on a real plan', () => {
    it('answers a one-shot call, from a token written back from the connection alone', async () => {
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live' })
        const { text } = await generateText({ model: kimi.model, system: 'Answer with one word.', prompt: 'What colour is a clear daytime sky?' })
        expect(text.toLowerCase()).toContain('blue')
    }, 120_000)

    it('calls a bridged Rerun tool, reads its result and resumes the session for the next message', async () => {
        let called = ''
        const tools = { secret_word: tool({ description: 'Returns the secret word of the day.', inputSchema: z.object({ reason: z.string().optional() }), execute: async () => ((called = 'yes'), 'pelican') }) }
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live', system: 'You are a coworker of Rerun. Use your tools when asked.', tools })
        const first = streamText({ model: kimi.model, prompt: 'Call the secret_word tool and tell me the word it returned, in one word.', stopWhen: stepCountIs(1) })
        const text = (await first.text).toLowerCase()
        expect(called).toBe('yes')
        expect(text).toContain('pelican')
        const sessionId = ((await first.providerMetadata)?.kimi as { sessionId?: string } | undefined)?.sessionId
        expect(sessionId).toBeTruthy()
        const second = streamText({
            model: kimi.model,
            messages: [
                { role: 'user', content: 'Call the secret_word tool and tell me the word it returned, in one word.' },
                { role: 'assistant', content: text },
                { role: 'user', content: 'Which word did the tool return? Do not call any tool.' },
            ],
            providerOptions: { kimi: { sessionId: sessionId! } },
            stopWhen: stepCountIs(1),
        })
        expect((await second.text).toLowerCase()).toContain('pelican')
        await kimi.close()
    }, 240_000)

    it('sees an image sent with the message', async () => {
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live' })
        const { text } = await generateText({
            model: kimi.model,
            messages: [{ role: 'user', content: [{ type: 'image', image: solidPng(220, 0, 0), mediaType: 'image/png' }, { type: 'text', text: 'What is the main colour of this image? One word.' }] }],
        })
        expect(text.toLowerCase()).toContain('red')
    }, 120_000)

    it.each([
        ['kimi/kimi-for-coding', 'low'],
        ['kimi/kimi-for-coding', 'max'],
        ['kimi/k3.1-pro', 'low'],
        ['kimi/k3.1-pro-highspeed', 'high'],
        ['kimi/kimi-for-coding-highspeed', null],
    ] as const)('answers on %s at effort %s', async (model, effort) => {
        const kimi = kimiLanguageModel({ connection: await connection(), model, agentId: 'live', effort })
        const answer = await generateText({ model: kimi.model, system: 'Answer with one number.', prompt: 'What is 17 + 25?' }).then(
            result => result.text,
            (error: unknown) => String(error)
        )
        // A tier that does not serve the model refuses it, and that refusal is what Rerun shows.
        if (answer.includes(KIMI_MODEL_NOT_IN_PLAN)) return
        expect(answer).toContain('42')
    }, 180_000)

    it('answers a structured one-shot call', async () => {
        const kimi = kimiLanguageModel({ connection: await connection(), model: 'kimi/kimi-for-coding', agentId: 'live' })
        const answer = await generateStructured({ model: kimi.model, schema: z.object({ city: z.string(), country: z.string() }), prompt: 'Which city is the capital of Japan, and in which country is it?' })
        expect(answer.city.toLowerCase()).toContain('tokyo')
        expect(answer.country.toLowerCase()).toContain('japan')
    }, 120_000)
})
