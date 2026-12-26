import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-codex-sound-'))
process.env.RERUN_API_KEY = ''

const { vi } = await import('vitest')

const downloads = vi.hoisted(() => ({ calls: [] as Array<{ url: string; options: unknown }>, respond: (): Response => new Response(null, { status: 500 }) }))

vi.mock('../lib/public-fetch.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../lib/public-fetch.js')>()),
    fetchPublic: async (url: string, _init: RequestInit, options: unknown) => {
        downloads.calls.push({ url, options })
        return downloads.respond()
    },
}))

const codex = vi.hoisted(() => ({ hasAppDefaults: true }))

vi.mock('../runtime/codex-cli.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/codex-cli.js')>()),
    codexHasAppDefaults: () => codex.hasAppDefaults,
}))

const { existsSync } = await import('node:fs')
const { readFile, readdir } = await import('node:fs/promises')
const { beforeEach, describe, expect, it } = await import('vitest')
const { fileCardSchema } = await import('@rerun/contracts')
const { workspaceDir } = await import('../config/paths.js')
const { SOUND_DIR, SOUND_MAX_BYTES, SOUND_TOOL, rewriteSoundPart } = await import('./codex-sound.js')
const { soundSection } = await import('./prompt/sections/sound.js')
const { agentConfigSchema } = await import('@rerun/contracts')

const AGENT = 'kratos'
const WAV = Buffer.from('RIFF....WAVEfmt fake track bytes')
const SIGNED = 'https://sdmnt4f2a.oaiusercontent.com/files/abc?se=2026-12-26&sig=SECRET'

type Link = { name?: unknown; size?: unknown; url?: unknown; mimeType?: string }

function soundResult(links: Link[], extra: Record<string, unknown> = {}) {
    const content = links.map(({ name = 'music-3s-1f2e.wav', size = WAV.length, url = SIGNED, mimeType = 'audio/wav' }) => ({ type: 'resource_link', uri: 'sediment://file_1', name, mimeType, size, _meta: { 'openai/downloadUrl': url } }))
    return {
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: 'mcp__codex_apps__sound.generate_audio',
        result: { type: 'mcpToolCall', id: 'call-1', server: 'codex_apps', tool: 'sound.generate_audio', status: 'completed', arguments: { prompt: 'five seconds of piano' }, result: { content }, error: null, durationMs: 4200, ...extra },
    }
}

const soundDir = () => resolve(workspaceDir(AGENT), SOUND_DIR)

beforeEach(() => {
    codex.hasAppDefaults = true
    downloads.calls.length = 0
    downloads.respond = () => new Response(WAV, { status: 200 })
})

describe('Sound files reach the coworker workspace', () => {
    it('downloads the track into sound/ and hands the chat a file card, without the signed link', async () => {
        const part = await rewriteSoundPart(AGENT, soundResult([{}, { name: 'music-3s-1f2e.dat', mimeType: 'application/octet-stream', size: 12 }]))

        expect(part.toolName).toBe(SOUND_TOOL)
        expect((part as { isError?: boolean }).isError).toBe(false)
        const card = fileCardSchema.parse((part as { result: unknown }).result)
        expect(card.files).toEqual([{ path: `${SOUND_DIR}/music-3s-1f2e.wav`, name: 'music-3s-1f2e.wav', size: WAV.length, scope: 'agent' }])
        expect(await readFile(resolve(soundDir(), 'music-3s-1f2e.wav'))).toEqual(WAV)
        expect(downloads.calls).toEqual([{ url: SIGNED, options: expect.objectContaining({ maxRedirects: 0 }) }])
        expect(JSON.stringify(part)).not.toContain('SECRET')
    })

    it('shows a track once when Codex reads it back in the same turn', async () => {
        const shown = new Set<string>()
        const generated = await rewriteSoundPart(AGENT, soundResult([{ name: 'music-5s-86a1.wav' }]), shown)
        const readBack = await rewriteSoundPart(AGENT, { ...soundResult([{ name: 'music-5s-86a1.wav' }]), toolCallId: 'call-2', toolName: 'mcp__codex_apps__sound.get_audio_result' }, shown)

        expect(fileCardSchema.parse((generated as { result: unknown }).result).files.map(file => file.name)).toEqual(['music-5s-86a1.wav'])
        expect(fileCardSchema.safeParse((readBack as { result: unknown }).result).success).toBe(false)
        expect(readBack).toMatchObject({ toolName: SOUND_TOOL, result: { result: { content: [{ type: 'resource_link', name: 'music-5s-86a1.wav' }] } } })
        expect(JSON.stringify(readBack)).not.toContain('SECRET')
        expect(downloads.calls).toHaveLength(1)
    })

    it('names every Sound call one way, from its first part on', async () => {
        const start = await rewriteSoundPart(AGENT, { type: 'tool-input-start', id: 'call-1', toolName: 'mcp__codex_apps__sound.generate_audio' })
        const other = await rewriteSoundPart(AGENT, { type: 'tool-call', toolCallId: 'call-2', toolName: 'mcp__github__list_issues', input: '{}' })
        expect(start.toolName).toBe(SOUND_TOOL)
        expect(other.toolName).toBe('mcp__github__list_issues')
    })

    it('keeps a Sound result that carries no audio as Codex gave it, its download links taken out', async () => {
        const part = await rewriteSoundPart(AGENT, soundResult([{ name: 'music-3s-1f2e.dat', mimeType: 'application/octet-stream', size: 12 }]))
        expect(part).toMatchObject({ toolName: SOUND_TOOL, result: { result: { content: [{ type: 'resource_link', name: 'music-3s-1f2e.dat' }] } } })
        expect(JSON.stringify(part)).not.toContain('SECRET')
        expect(downloads.calls).toHaveLength(0)
    })

    it('passes on the reason of a call that failed', async () => {
        const part = await rewriteSoundPart(AGENT, soundResult([], { status: 'failed', error: { message: 'Sound is not available on this plan' } }))
        expect(part).toMatchObject({ result: { error: 'Sound is not available on this plan' }, isError: true })
    })

    it.each([
        ['an address that is not https', { url: 'http://sdmnt4f2a.oaiusercontent.com/files/abc?sig=SECRET' }],
        ['a host outside OpenAI file storage', { url: 'https://evil.example.com/files/abc?sig=SECRET' }],
        ['a look-alike host', { url: 'https://sdmnt4f2a.oaiusercontent.com.evil.example/abc?sig=SECRET' }],
        ['a name with a path in it', { name: '../soul.md' }],
        ['a hidden name', { name: '.bashrc' }],
        ['a size above the limit', { size: SOUND_MAX_BYTES + 1 }],
        ['no size', { size: 'big' }],
    ])('refuses %s, and downloads nothing', async (_case, link) => {
        const part = await rewriteSoundPart(AGENT, soundResult([link]))
        expect(part).toMatchObject({ toolName: SOUND_TOOL, isError: true, result: { error: expect.stringContaining('Could not keep the sound') } })
        expect(JSON.stringify(part)).not.toContain('SECRET')
        expect(downloads.calls).toHaveLength(0)
    })

    it('refuses a redirect, and a body that is not the size announced, leaving no file behind', async () => {
        downloads.respond = () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/x' } })
        const redirected = await rewriteSoundPart(AGENT, soundResult([{ name: 'redirected.wav' }]))
        expect(redirected).toMatchObject({ isError: true, result: { error: expect.stringContaining('HTTP 302') } })

        downloads.respond = () => new Response(Buffer.concat([WAV, WAV]), { status: 200 })
        const longer = await rewriteSoundPart(AGENT, soundResult([{ name: 'longer.wav' }]))
        expect(longer).toMatchObject({ isError: true, result: { error: expect.stringContaining(`is larger than ${WAV.length} bytes`) } })

        downloads.respond = () => new Response(WAV.subarray(0, 4), { status: 200 })
        const shorter = await rewriteSoundPart(AGENT, soundResult([{ name: 'shorter.wav' }]))
        expect(shorter).toMatchObject({ isError: true, result: { error: expect.stringContaining(`with 4 bytes instead of ${WAV.length}`) } })

        expect(existsSync(resolve(soundDir(), 'redirected.wav'))).toBe(false)
        expect(existsSync(resolve(soundDir(), 'longer.wav'))).toBe(false)
        expect(existsSync(resolve(soundDir(), 'shorter.wav'))).toBe(false)
        expect((await readdir(soundDir())).filter(name => name.endsWith('.part'))).toEqual([])
    })
})

describe('the Sound note of the prompt', () => {
    const tools = agentConfigSchema.parse({ name: 'k' }).tools
    const note = (provider: string, sound: boolean) => soundSection({ provider, tools: { ...tools, sound } } as never)

    it('tells a coworker on a ChatGPT subscription where its files land', () => {
        expect(note('codex', true)).toContain(`${SOUND_DIR}/`)
    })

    it('says nothing with Sound off, nor on another provider, nor on a Codex too old to open it alone', () => {
        expect(note('codex', false)).toBe('')
        expect(note('anthropic', true)).toBe('')
        codex.hasAppDefaults = false
        expect(note('codex', true)).toBe('')
    })
})
