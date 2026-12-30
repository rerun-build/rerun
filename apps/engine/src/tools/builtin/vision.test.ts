import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RunContext } from '../../runtime/context.js'
import { runTool } from '../__fixtures__/run-tool.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vision-'))

const { model } = vi.hoisted(() => ({
    model: { hang: false, prompts: [] as unknown[], calls: [] as unknown[][] },
}))

vi.mock('../../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    return {
        ...actual,
        modelFor: (...args: unknown[]) => {
            model.calls.push(args)
            return new MockLanguageModelV3({
                doGenerate: async options => {
                    model.prompts.push(options.prompt)
                    // Deaf to the abort signal on purpose: the call that held a run for hours had
                    // no socket left to cancel.
                    if (model.hang) return new Promise(() => {})
                    return {
                        content: [{ type: 'text', text: 'a ring on a white background' }],
                        finishReason: { unified: 'stop', raw: 'stop' },
                        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
                        warnings: [],
                    }
                },
            })
        },
    }
})

const { afterEach, describe, expect, it } = await import('vitest')
const sharp = (await import('sharp')).default
const { workspaceDir } = await import('../../config/paths.js')
const { visionTools } = await import('./vision.js')
const { filesystemTools } = await import('./filesystem.js')
const { claudeBridgeHandler } = await import('../../agents/cli-mcp-config.js')

const agentId = 'viewer'
const uploads = resolve(workspaceDir(agentId), 'chat-uploads')
mkdirSync(uploads, { recursive: true })

function ctxWith(abortSignal?: AbortSignal) {
    return { agent: { id: agentId, resolved: { provider: 'rerun' } }, sessionId: 's', logger: { warn: () => {} }, abortSignal } as any
}

async function analyze(ctx: ReturnType<typeof ctxWith>, imagePath: string, timeoutMs?: number): Promise<string> {
    return (await runTool(visionTools(ctx, timeoutMs).vision_analyze, { imagePath, prompt: 'What is it?' }, { toolCallId: 'call-1', messages: [] })) as string
}

function sentImage(): { data: Uint8Array; mediaType: string } {
    const prompt = model.prompts.at(-1) as Array<{ role: string; content: Array<{ type: string; data: Uint8Array; mediaType: string }> }>
    const file = prompt.flatMap(m => (Array.isArray(m.content) ? m.content : [])).find(p => p.type === 'file')
    if (!file) throw new Error('no image reached the model')
    return file
}

async function png(name: string, width: number, height: number): Promise<void> {
    const image = await sharp({ create: { width, height, channels: 3, background: '#c0ffee' } }).png().toBuffer()
    writeFileSync(resolve(uploads, name), image)
}

afterEach(() => {
    model.hang = false
    model.prompts.length = 0
    model.calls.length = 0
})

describe('vision_analyze', () => {
    it('scales a large image down to 2048px before sending it', async () => {
        await png('large.png', 4000, 3000)

        expect(await analyze(ctxWith(), 'chat-uploads/large.png')).toBe('a ring on a white background')

        const sent = sentImage()
        expect(sent.mediaType).toBe('image/webp')
        const { width, height } = await sharp(Buffer.from(sent.data)).metadata()
        expect(Math.max(width!, height!)).toBe(2048)
    })

    it('sends a small image as it is', async () => {
        await png('small.png', 400, 300)

        await analyze(ctxWith(), 'chat-uploads/small.png')

        expect(sentImage().mediaType).toBe('image/png')
    })

    it('says a file that is not an image cannot be read', async () => {
        writeFileSync(resolve(uploads, 'broken.png'), 'not an image')

        expect(await analyze(ctxWith(), 'chat-uploads/broken.png')).toMatch(/^Could not read chat-uploads\/broken\.png as an image/)
        expect(model.prompts).toHaveLength(0)
    })

    // The call runs with none of Antigravity's tools: a file it is told to open would stay shut.
    it('hands Antigravity the picture itself, not a file to open', async () => {
        await png('small.png', 400, 300)
        const ctx = { ...ctxWith(), agent: { id: agentId, resolved: { provider: 'antigravity', model: 'agy/gemini-4-hydrogen' } } }

        await analyze(ctx, 'chat-uploads/small.png')

        expect(sentImage().mediaType).toBe('image/png')
    })

    it('gives up on a model that never answers', async () => {
        await png('slow.png', 400, 300)
        model.hang = true

        expect(await analyze(ctxWith(), 'chat-uploads/slow.png', 50)).toMatch(/^Vision analysis timed out/)
    })

    it('lets a stopped run end while the model is still silent', async () => {
        await png('stopped.png', 400, 300)
        model.hang = true
        const run = new AbortController()

        const pending = analyze(ctxWith(run.signal), 'chat-uploads/stopped.png')
        setTimeout(() => run.abort(), 20)

        await expect(pending).rejects.toBeDefined()
    })
})

describe('vision_analyze on an OpenCode model that cannot see', () => {
    const openCodeCtx = (models: string[]) =>
        ({
            agent: { id: agentId, resolved: { provider: 'opencode', model: 'go/deepseek-v4-pro', connection: { id: 'oc', config: { provider: 'opencode', models }, env: {} } } },
            sessionId: 'session-9',
            logger: { warn: () => {} },
        }) as any

    it('asks a model of the same connection that sees, in the same conversation', async () => {
        await png('small.png', 40, 30)
        expect(await analyze(openCodeCtx(['go/deepseek-v4-pro', 'go/kimi-k3.1-pro']), 'chat-uploads/small.png')).toBe('a ring on a white background')
        const [, override, , , options] = model.calls.at(-1) as [unknown, { model: string }, unknown, unknown, { sessionId: string }]
        expect(override).toEqual({ model: 'go/kimi-k3.1-pro' })
        expect(options.sessionId).toBe('session-9')
    })

    it('says so plainly when none of its models sees, without calling one', async () => {
        await png('small.png', 40, 30)
        expect(await analyze(openCodeCtx(['go/deepseek-v4-pro', 'go/glm-5.3']), 'chat-uploads/small.png')).toContain('None of the models switched on for this OpenCode connection can read images')
        expect(model.calls).toHaveLength(0)
    })
})

describe('fs_read on an image', () => {
    const runCtx = (provider: string, model = 'claude-sonnet-5-5', connection: unknown = null) =>
        ({ agent: { id: agentId, resolved: { provider, model, connection } }, provider, model }) as unknown as RunContext
    const read = async (ctx: RunContext, path: string) => filesystemTools(ctx).fs_read.execute!({ path }, { toolCallId: 'c', messages: [] })

    it('hands the picture itself to a model that sees, scaled down, without asking another model', async () => {
        await png('pixel.png', 4000, 3000)
        const ctx = runCtx('anthropic')

        const result = await read(ctx, 'chat-uploads/pixel.png')

        expect(result).toMatchObject({ image: 'chat-uploads/pixel.png', screenshotId: expect.any(String) })
        const kept = ctx.screenshots!.get(result.screenshotId)!
        expect(kept.caption).toBe('Image chat-uploads/pixel.png:')
        expect(kept.mediaType).toBe('image/webp')
        const { width, height } = await sharp(kept.image).metadata()
        expect(Math.max(width!, height!)).toBe(2048)
        expect(model.calls).toHaveLength(0)
    })

    it('names the type the bytes have, not the one the extension claims', async () => {
        writeFileSync(resolve(uploads, 'photo.png'), await sharp({ create: { width: 40, height: 30, channels: 3, background: '#c0ffee' } }).jpeg().toBuffer())
        const ctx = runCtx('anthropic')

        const result = await read(ctx, 'chat-uploads/photo.png')

        expect(ctx.screenshots!.get(result.screenshotId)!.mediaType).toBe('image/jpeg')
    })

    it('refuses an SVG named as a PNG, before anything draws it', async () => {
        writeFileSync(resolve(uploads, 'vector.png'), '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24"/></svg>')

        expect(await read(runCtx('anthropic'), 'chat-uploads/vector.png')).toBe('Could not read chat-uploads/vector.png as an image: not a PNG, JPEG, GIF or WebP image')
    })

    it('tells the model to open an image again once it left the view', async () => {
        await png('small.png', 40, 30)

        expect((await read(runCtx('anthropic'), 'chat-uploads/small.png')).note).toMatch(/when no image follows, open it again/)
    })

    it('points a model that cannot see at vision_analyze in the description of fs_read', () => {
        const opencode = runCtx('opencode', 'go/deepseek-v4-pro', { id: 'oc', config: { provider: 'opencode', models: ['go/deepseek-v4-pro'] }, env: {} })

        expect(filesystemTools(opencode).fs_read.description).toMatch(/ask vision_analyze about it/)
        expect(filesystemTools(runCtx('anthropic')).fs_read.description).toMatch(/shown to you as the image itself/)
    })

    it('carries the picture across the Claude bridge', async () => {
        await png('small.png', 40, 30)
        const ctx = runCtx('claude-code')
        const handler = claudeBridgeHandler(filesystemTools(ctx).fs_read, id => ctx.screenshots?.get(id))

        const { content } = await handler({ path: 'chat-uploads/small.png' }, {})

        expect(content.map(part => part.type)).toEqual(['text', 'image'])
        expect(content[1]).toMatchObject({ mimeType: 'image/png' })
    })

    it('points Codex at the file for its own view_image', async () => {
        await png('small.png', 40, 30)
        const ctx = runCtx('codex', 'gpt-5.5')

        expect(await read(ctx, 'chat-uploads/small.png')).toEqual({ image: 'chat-uploads/small.png', imagePath: resolve(uploads, 'small.png'), next: 'Open imagePath with view_image to see it.' })
        expect(ctx.screenshots).toBeUndefined()
    })

    const agyCtx = (shell: boolean, readOnly = false) => ({ ...runCtx('antigravity', 'agy/gemini-4-hydrogen'), readOnly, agent: { id: agentId, resolved: { provider: 'antigravity', model: 'agy/gemini-4-hydrogen', connection: null }, config: { tools: { shell }, readOnly: false } } }) as unknown as RunContext

    it('points Antigravity at the file for its own read_file, on a coworker that has the shell', async () => {
        await png('small.png', 40, 30)

        expect(await read(agyCtx(true), 'chat-uploads/small.png')).toEqual({ image: 'chat-uploads/small.png', imagePath: resolve(uploads, 'small.png'), next: 'Open imagePath with read_file to see it.' })
    })

    // Without the shell, or reading only, the run has none of Antigravity's tools: nothing opens the file.
    it('sends a run on Antigravity without its read_file to vision_analyze', async () => {
        await png('small.png', 40, 30)

        expect(await read(agyCtx(false), 'chat-uploads/small.png')).toBe('This model cannot see images. Ask vision_analyze about chat-uploads/small.png instead.')
        expect(await read(agyCtx(true, true), 'chat-uploads/small.png')).toBe('This model cannot see images. Ask vision_analyze about chat-uploads/small.png instead.')
        expect(filesystemTools(agyCtx(false)).fs_read.description).toMatch(/ask vision_analyze about it/)
    })

    it('sends a model that cannot see to vision_analyze', async () => {
        await png('small.png', 40, 30)
        const ctx = runCtx('opencode', 'go/deepseek-v4-pro', { id: 'oc', config: { provider: 'opencode', models: ['go/deepseek-v4-pro'] }, env: {} })

        expect(await read(ctx, 'chat-uploads/small.png')).toBe('This model cannot see images. Ask vision_analyze about chat-uploads/small.png instead.')
        expect(ctx.screenshots).toBeUndefined()
    })

    it('says a broken or missing image cannot be read', async () => {
        writeFileSync(resolve(uploads, 'broken.png'), 'not an image')
        const ctx = runCtx('anthropic')

        expect(await read(ctx, 'chat-uploads/broken.png')).toMatch(/^Could not read chat-uploads\/broken\.png as an image/)
        expect(await read(ctx, 'chat-uploads/none.png')).toBe('File not found: chat-uploads/none.png')
        expect(ctx.screenshots).toBeUndefined()
    })

    it('still reads any other file as text', async () => {
        writeFileSync(resolve(uploads, 'notes.txt'), 'hello')

        expect(await read(runCtx('anthropic'), 'chat-uploads/notes.txt')).toBe('hello')
    })
})
