import type { LanguageModelMiddleware } from 'ai'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { isRecord, type FileCard } from '@rerun/contracts'
import { workspaceDir } from '../config/paths.js'
import { HttpError } from '../lib/errors.js'
import { fetchPublic } from '../lib/public-fetch.js'
import { logger } from '../lib/logger.js'
import { capAt } from '../lib/stream.js'
import { parseJsonOr } from '../lib/json.js'
import { codexHasAppDefaults } from '../runtime/codex-cli.js'
import { runToolsConfig } from '../tools/read-only.js'
import type { CodexConfigOverrides } from './cli-mcp-config.js'
import { partRewriteMiddleware } from './part-rewrite-middleware.js'
import type { LoadedAgent } from './types.js'

// Sound is a ChatGPT app, not an API: a subscription reaches it through Codex, whose apps Rerun keeps
// closed. These open that one app alone, every other one staying shut (read back against 0.171).
export const CODEX_SOUND_OVERRIDES: CodexConfigOverrides = {
    'features.apps': true,
    'apps._default.enabled': false,
    'apps.connector_openai_audiogen.enabled': true,
}

// The namespace Codex lists the apps' tools under, kept a direct model tool like the bridge's.
export const CODEX_APPS_NAMESPACE = 'mcp__codex_apps'

export const SOUND_TOOL = 'sound_generation'
export const SOUND_DIR = 'sound'

// The limits the plugin's own save_track.py holds a track to.
export const SOUND_MAX_BYTES = 116 * 1024 * 1024
const SOUND_HOST = /^sdmnt[a-z0-9]+\.oaiusercontent\.com$/
const SOUND_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const SOUND_DOWNLOAD_TIMEOUT_MS = 120_000
const SOUND_TOOL_NAME = /^mcp__codex_apps__sound[._]/

// A check-in and a read-only coworker never make a file, nor spend the plan on one.
export function codexRunsSound(agent: LoadedAgent, readOnly: boolean | undefined): boolean {
    return !readOnly && runToolsConfig(agent.config).tools.sound && codexHasAppDefaults()
}

type SoundLink = { name: string; size: number; url: string }

type ToolPart = { type: string; toolName?: string; result?: unknown; preliminary?: boolean; isError?: boolean }

class SoundRefused extends Error {}

function mcpItem(value: unknown): Record<string, unknown> | null {
    const item = typeof value === 'string' ? parseJsonOr(value, null) : value
    return isRecord(item) ? item : null
}

function audioLinksOf(item: Record<string, unknown>): unknown[] {
    const content = isRecord(item.result) ? item.result.content : undefined
    if (!Array.isArray(content)) return []
    return content.filter(entry => isRecord(entry) && entry.type === 'resource_link' && typeof entry.mimeType === 'string' && entry.mimeType.startsWith('audio/'))
}

// The signed address is never part of a message: the reason names the file at most.
function soundLink(entry: unknown): SoundLink {
    const link = entry as { name?: unknown; size?: unknown; _meta?: unknown }
    const name = typeof link.name === 'string' ? link.name : ''
    if (!SOUND_NAME.test(name)) throw new SoundRefused('the sound came back under a name that is not a plain file name')
    if (typeof link.size !== 'number' || !Number.isInteger(link.size) || link.size <= 0 || link.size > SOUND_MAX_BYTES) throw new SoundRefused(`${name} has no size, or one above ${SOUND_MAX_BYTES} bytes`)
    const url = isRecord(link._meta) ? link._meta['openai/downloadUrl'] : undefined
    const parsed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null
    if (!parsed || parsed.protocol !== 'https:' || !SOUND_HOST.test(parsed.hostname)) throw new SoundRefused(`${name} does not come from OpenAI's file storage`)
    return { name, size: link.size, url: parsed.toString() }
}

async function download(link: SoundLink, dir: string): Promise<void> {
    const target = resolve(dir, link.name)
    const partial = resolve(dir, `.${link.name}.part`)
    try {
        const res = await fetchPublic(link.url, {}, { maxRedirects: 0, timeoutMs: SOUND_DOWNLOAD_TIMEOUT_MS }).catch(() => {
            throw new SoundRefused(`${link.name} could not be downloaded`)
        })
        if (res.status !== 200 || !res.body) throw new SoundRefused(`${link.name} could not be downloaded (HTTP ${res.status})`)
        await pipeline(Readable.fromWeb(res.body as WebReadableStream), capAt(link.size, max => `${link.name} is larger than ${max} bytes`), createWriteStream(partial)).catch((e: unknown) => {
            if (e instanceof SoundRefused) throw e
            throw new SoundRefused(e instanceof HttpError ? e.message : `${link.name} stopped downloading`)
        })
        const { size } = await stat(partial)
        if (size !== link.size) throw new SoundRefused(`${link.name} came back with ${size} bytes instead of ${link.size}`)
        await rename(partial, target)
    } finally {
        await rm(partial, { force: true })
    }
}

// Downloads every audio file of a Sound result into the coworker's workspace, where the chat can play it.
// Codex asks for a track, then reads it back (`get_audio_result`): both answers name the same file, which
// the turn downloads and shows once.
async function saveSoundTracks(agentId: string, item: Record<string, unknown>, shown: Set<string>): Promise<FileCard | null> {
    const links = audioLinksOf(item).map(soundLink).filter(link => !shown.has(link.name))
    if (links.length === 0) return null
    const dir = resolve(workspaceDir(agentId), SOUND_DIR)
    await mkdir(dir, { recursive: true })
    const files: FileCard['files'] = []
    for (const link of links) {
        await download(link, dir)
        shown.add(link.name)
        files.push({ path: `${SOUND_DIR}/${link.name}`, name: link.name, size: link.size, scope: 'agent' })
    }
    return { kind: 'file', files }
}

// A signed link opens its file without any sign-in: no result Rerun keeps carries one.
function withoutDownloadLinks(item: Record<string, unknown>): Record<string, unknown> {
    if (!isRecord(item.result) || !Array.isArray(item.result.content)) return item
    const content = item.result.content.map(entry => {
        if (!isRecord(entry) || entry.type !== 'resource_link') return entry
        const kept = { ...entry }
        delete kept._meta
        return kept
    })
    return { ...item, result: { ...item.result, content } }
}

function failureText(item: Record<string, unknown>): string {
    return isRecord(item.error) && typeof item.error.message === 'string' && item.error.message ? item.error.message : 'Sound could not make this file'
}

// Every Sound tool reaches the chat under one name. A result that carries audio becomes a file card,
// any other one loses its download links, so neither the stored transcript nor the stream keeps a
// signed link. The model still has the result as Codex gave it, in its own thread.
export async function rewriteSoundPart<Part extends { type: string }>(agentId: string, part: Part, shown: Set<string> = new Set()): Promise<Part> {
    const tool = part as Part & ToolPart
    if (typeof tool.toolName !== 'string' || !SOUND_TOOL_NAME.test(tool.toolName)) return part
    const renamed = { ...part, toolName: SOUND_TOOL }
    if (tool.type !== 'tool-result') return renamed
    if (tool.preliminary) return { ...renamed, result: {} }
    const item = mcpItem(tool.result)
    if (!item) return renamed
    if (item.status === 'failed' || tool.isError) return { ...renamed, result: { error: failureText(item) }, isError: true }
    try {
        const card = await saveSoundTracks(agentId, item, shown)
        return card ? { ...renamed, result: card, isError: false } : { ...renamed, result: withoutDownloadLinks(item) }
    } catch (e) {
        if (!(e instanceof SoundRefused)) logger.warn({ err: e, agentId }, 'codex: a Sound file could not be written')
        const reason = e instanceof SoundRefused ? e.message : 'the file could not be written'
        return { ...renamed, result: { error: `Could not keep the sound: ${reason}` }, isError: true }
    }
}

export function createCodexSoundMiddleware(agentId: string): LanguageModelMiddleware {
    return partRewriteMiddleware(() => {
        const shown = new Set<string>()
        return part => rewriteSoundPart(agentId, part, shown)
    })
}
