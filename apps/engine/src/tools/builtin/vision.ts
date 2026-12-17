import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { extname } from 'node:path'
import { generateText } from 'ai'
import { tool, type ModelMessage, type ToolSet } from 'ai'
import { z } from 'zod'
import { resolveInWorkspace } from '../sandbox.js'
import { CLI_PROVIDERS, modelFor, type ModelOverride } from '../../agents/providers.js'
import { opensToolImages } from '../../agents/types.js'
import { modelSeesImages, opencodeVisionModel } from '../../agents/opencode.js'
import { grokVisionModel } from '../../agents/grok.js'
import { NO_AZURE_VISION_MODEL, azureVisionModel } from '../../agents/azure.js'
import type { Provider } from '@rerun/contracts'
import { ensureCliAuth } from '../../connections/cli-auth.js'
import { deadlineSignal, raceAbort } from '../../lib/abort.js'
import type { RunContext } from '../../runtime/context.js'
import { createScreenshotStore } from '../../runtime/screenshots.js'

const MEDIA_TYPES: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
}

// A CLI provider is handed a prompt, not a message array: the Claude Code transport only forwards
// inline image parts when the prompt is streamed in, and even then the CLI drops them often enough
// that the model answers "no image was provided" without any error. Both CLIs read image files
// natively, so pointing them at the path is the only reliable way in, and it skips base64-ing a
// screenshot the agent already has on disk. Codex does it through `view_image`; Claude through its
// `Read`, which this one-shot call alone reopens, since a run has no built-in at all.
const CLAUDE_VISION_TOOLS = ['Read'] as const

// A call that never settles would hold the whole run on this tool, and Stop with it: the SDK waits
// for every pending tool before it lets the run end.
const VISION_TIMEOUT_MS = 10 * 60 * 1000

// OpenAI scales every image down to fit 2048px before looking at it, so nothing the model sees is
// lost here. What is saved is the request: base64 grows a file by a third, and a phone photo or a
// full-page screenshot then weighs 10MB and more on its way through the hub.
const VISION_MAX_EDGE = 2048
const VISION_MAX_BYTES = 4 * 1024 * 1024

// The type is read from the bytes: a provider takes the one it is told for a picture in a tool result,
// and refuses a JPEG saved as `.png`.
const SENT_AS_IS: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }

async function downscaleForVision(image: Buffer): Promise<{ image: Buffer; mediaType: string }> {
    const { default: sharp } = await import('sharp')
    const { width = 0, height = 0, format = '' } = await sharp(image).metadata()
    const mediaType = SENT_AS_IS[format]
    if (mediaType && Math.max(width, height) <= VISION_MAX_EDGE && image.byteLength <= VISION_MAX_BYTES) return { image, mediaType }
    const reduced = await sharp(image).rotate().resize(VISION_MAX_EDGE, VISION_MAX_EDGE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer()
    return { image: reduced, mediaType: 'image/webp' }
}

// Claude Code and Codex open the file with a reader of their own. Antigravity takes the picture in the
// prompt: the call runs with none of its tools.
async function imageMessages(ctx: RunContext, target: string, prompt: string): Promise<ModelMessage[]> {
    const { provider } = ctx.agent.resolved
    if (CLI_PROVIDERS.has(provider) && provider !== 'antigravity') {
        return [{ role: 'user', content: `Open the image file at ${target} with your file reader, then answer about what it shows and nothing else.\n\n${prompt}` }]
    }
    const sent = await downscaleForVision(await readFile(target))
    return [{ role: 'user', content: [{ type: 'image', image: sent.image, mediaType: sent.mediaType }, { type: 'text', text: prompt }] }]
}

function imageMediaType(path: string): string | undefined {
    return MEDIA_TYPES[extname(path).toLowerCase()]
}

type OpenedImage = { image: string; screenshotId: string; note: string } | { image: string; imagePath: string; next: string }

// The picture itself, for the run's own model to look at: the run attaches it to this result, as it
// does a screenshot of the screen. Codex's bridge carries text only, and Codex opens a file with a
// tool of its own. A model that cannot see gets a word instead, never a picture it would drop.
// The run keeps only the latest pictures in view, screenshots included: an image opened earlier may be gone.
const OPENED_IMAGE_NOTE = 'The image follows this result. Only the latest images you opened stay in view, for this turn only: when no image follows, open it again with fs_read.'

async function openImageForModel(ctx: RunContext, target: string, path: string, sees: boolean): Promise<OpenedImage | string> {
    if (!sees) return `This model cannot see images. Ask vision_analyze about ${path} instead.`
    if (!existsSync(target)) return `File not found: ${path}`
    if (ctx.provider === 'codex') return { image: path, imagePath: target, next: 'Open imagePath with view_image to see it.' }
    if (ctx.provider === 'antigravity') return { image: path, imagePath: target, next: 'Open imagePath with read_file to see it.' }
    let sent: { image: Buffer; mediaType: string }
    try {
        sent = await downscaleForVision(await readFile(target))
    } catch (e) {
        return `Could not read ${path} as an image: ${(e as Error).message}`
    }
    ctx.screenshots ??= createScreenshotStore()
    const screenshotId = ctx.screenshots.add({ ...sent, caption: `Image ${path}:` })
    return { image: path, screenshotId, note: OPENED_IMAGE_NOTE }
}

export function runSeesImages(ctx: RunContext): boolean {
    return modelSeesImages(ctx.provider, ctx.model, ctx.agent.resolved?.connection) && opensToolImages(ctx.provider, ctx.agent.config, !!ctx.readOnly)
}

export function imagesForModel(ctx: RunContext) {
    const sees = runSeesImages(ctx)
    return {
        description: sees ? 'A PNG, JPEG, GIF or WebP image is shown to you as the image itself.' : 'To know what an image shows, ask vision_analyze about it.',
        is: (path: string) => imageMediaType(path) !== undefined,
        open: (target: string, path: string) => openImageForModel(ctx, target, path, sees),
    }
}

export const NO_VISION_MODEL =
    'None of the models switched on for this OpenCode connection can read images. Switch one on that can (most Go models do), or go on without the image.'

export const NO_GROK_VISION_MODEL = 'None of the models switched on for this Grok connection can read images. Switch on Grok 4.6 or later, or go on without the image.'

const NO_VISION_MODEL_OF: Partial<Record<Provider, string>> = { grok: NO_GROK_VISION_MODEL, azure: NO_AZURE_VISION_MODEL }

// The model the run is on, unless it is a model that cannot see: then another model of the same
// connection that can, or null when it has none.
function visionModelFor(ctx: RunContext): ModelOverride | undefined | null {
    const { provider, model, connection } = ctx.agent.resolved
    if (modelSeesImages(provider, model, connection)) return undefined
    const seeing = provider === 'grok' ? grokVisionModel(connection) : provider === 'azure' ? azureVisionModel(connection) : opencodeVisionModel(connection)
    return seeing ? { model: seeing } : null
}

export function visionTools(ctx: RunContext, timeoutMs = VISION_TIMEOUT_MS): ToolSet {
    const id = ctx.agent.id
    return {
        vision_analyze: tool({
            description: 'Ask a separate multimodal model about an image file from your workspace, and get its answer back as text. Provide a prompt describing what to look for (e.g. extract text, describe the layout, read a chart). To see an image yourself, open it with fs_read instead: this is for a model that cannot see images, or a second opinion.',
            inputSchema: z.object({
                imagePath: z.string().describe('Workspace-relative path to a PNG, JPEG, GIF or WebP image'),
                prompt: z.string().describe('What you want to know about the image'),
            }),
            execute: async ({ imagePath, prompt }, { abortSignal }) => {
                const target = await resolveInWorkspace(id, imagePath)
                if (!existsSync(target)) return `Image not found: ${imagePath}`
                if (!imageMediaType(imagePath)) return `Unsupported image type: ${imagePath}`
                let messages: ModelMessage[]
                try {
                    messages = await imageMessages(ctx, target, prompt)
                } catch (e) {
                    return `Could not read ${imagePath} as an image: ${(e as Error).message}`
                }
                const seeing = visionModelFor(ctx)
                if (seeing === null) return NO_VISION_MODEL_OF[ctx.agent.resolved.provider] ?? NO_VISION_MODEL
                const runSignal = ctx.abortSignal ?? abortSignal
                const signal = deadlineSignal(timeoutMs, runSignal)
                let release = () => {}
                try {
                    release = await ensureCliAuth(ctx.agent.resolved.provider, ctx.agent.resolved.connection)
                    const { text } = await raceAbort(
                        generateText({
                            model: modelFor(ctx.agent, seeing, undefined, undefined, { claudeTools: CLAUDE_VISION_TOOLS, sessionId: ctx.sessionId }),
                            messages,
                            abortSignal: signal,
                        }),
                        signal,
                    )
                    return text || '(the model returned no text)'
                } catch (e) {
                    if (runSignal?.aborted) throw e
                    if (signal.aborted) {
                        ctx.logger.warn({ agent: id, provider: ctx.agent.resolved.provider, imagePath, timeoutMs }, 'vision analysis timed out')
                        return `Vision analysis timed out after ${Math.round(timeoutMs / 60_000)} min with no answer from the model. Try again, or go on without it.`
                    }
                    return `Vision analysis failed (the configured model may not support images): ${(e as Error).message}`
                } finally {
                    release()
                }
            },
        }),
    }
}
