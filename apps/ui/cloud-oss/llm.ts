import { openRouterApiBase, RERUN_MODELS, RERUN_TIERS, rerunTierOf, withAnthropicCacheBreakpoints, type RerunUpstreamModels } from '@rerun/contracts'

import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { notInRegionAnswer } from '@/lib/ai/openrouter'
import { forwardMeetingTranscription, readMeetingTranscriptionRequest } from '@/lib/meetings/transcription'
import { RERUN_TIER_REASONING, RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'

const ANTHROPIC_PROVIDER = { provider: { order: ['anthropic'] } }

// The Rerun models of a self-hosted install run on its own OpenRouter key (OPENROUTER_API_KEY):
// the same tiers as Rerun Cloud, with no credit to count. A box the app does not know is refused,
// so the key never serves anybody else.
// The workspace whose box it is, null for a box the app does not know.
async function knownBox(req: Request): Promise<number | null> {
    const header = req.headers.get('authorization') ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    return token ? ((await authenticateEngineToken(token))?.workspaceId ?? null) : null
}

export async function rerunChatCompletions(req: Request): Promise<Response> {
    const workspaceId = await knownBox(req)
    if (workspaceId === null) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const key = process.env.OPENROUTER_API_KEY
    // The OpenAI error shape is what the engine's SDK reads the sentence out of, and a 403 is neither
    // retried nor taken for an overloaded provider: the chat shows the sentence itself.
    if (!key) return Response.json({ error: { message: 'Set OPENROUTER_API_KEY to run the Rerun models, or connect another AI provider in the app.', code: 'rerun_models_not_configured' } }, { status: 403 })

    let body: Record<string, unknown>
    try {
        body = (await req.json()) as Record<string, unknown>
    } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const tier = rerunTierOf(body.model)
    const model = RERUN_UPSTREAM_MODELS[tier]
    const reasoning = RERUN_TIER_REASONING[tier]
    const region = await workspaceAiRegion(workspaceId)
    const upstream = await fetch(`${openRouterApiBase(region)}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ ...(model.startsWith('anthropic/') ? { ...withAnthropicCacheBreakpoints(body), ...ANTHROPIC_PROVIDER } : body), model, ...(reasoning ? { reasoning } : {}) }),
        signal: body.stream === true ? req.signal : undefined,
    })
    if (!upstream.ok) console.error('[llm] upstream refused', { status: upstream.status, model, body: (await upstream.clone().text().catch(() => '')).slice(0, 2000) })
    const refused = !upstream.ok && (await notInRegionAnswer(upstream, region))
    if (refused) return refused
    // fetch has already decompressed the body: passing its headers on would announce a gzip body
    // that no longer is one, and every call that does not stream would fail to parse it.
    return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' } })
}

// A self-hosted install runs Rerun's tiers on its own key, with no organization catalogue.
export async function rerunUpstreamModel(_workspaceId: number, model: string): Promise<string | null> {
    return RERUN_UPSTREAM_MODELS[rerunTierOf(model)]
}

// No organization: the install's own key pays, and the region check reads it from the env.
export async function workspaceModelKey(_workspaceId: number): Promise<string | null> {
    return null
}

export async function rerunModels(req: Request): Promise<Response> {
    if ((await knownBox(req)) === null) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const models = Object.fromEntries(RERUN_TIERS.map(tier => [RERUN_MODELS[tier], RERUN_UPSTREAM_MODELS[tier]]))
    return Response.json({ models } satisfies RerunUpstreamModels)
}

// What a coworker in a call hears, transcribed on the install's own OpenRouter key: no credit to count.
export async function rerunMeetingTranscription(req: Request): Promise<Response> {
    const workspaceId = await knownBox(req)
    if (workspaceId === null) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const key = process.env.OPENROUTER_API_KEY
    if (!key) return Response.json({ error: 'transcription_not_configured' }, { status: 403 })
    const request = await readMeetingTranscriptionRequest(req)
    if (!request) return Response.json({ error: 'Invalid request' }, { status: 400 })
    const { response } = await forwardMeetingTranscription(key, request, await workspaceAiRegion(workspaceId), req.signal)
    return response
}
