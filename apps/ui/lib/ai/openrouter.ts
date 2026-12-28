import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { isNotInRegionError, openRouterApiBase, readTextCapped, type AiRegion } from '@rerun/contracts'

export function hasOpenRouterKey(): boolean {
    return Boolean(process.env.OPENROUTER_API_KEY)
}

// `region`: the route of the workspace whose content the call reads. Rerun's own calls stay global.
export function openrouter(modelId: string, region: AiRegion = 'global') {
    return createOpenAICompatible({
        name: 'openrouter',
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: openRouterApiBase(region),
        // Without it generateObject only asks for json_object and the schema never reaches the model.
        supportsStructuredOutputs: true,
    })(modelId)
}

// What writes a line a customer receives (an email, a WhatsApp message): DeepSeek answered in English to
// a French and a Brazilian customer.
export const COPY_MODEL = 'anthropic/claude-haiku-5.5'

// The small calls Rerun makes on its own inside a workspace (titles, names, schedules), tens of thousands
// a day: DeepSeek reads them for a fraction of Claude's price, Haiku takes over when no host answers.
const LIGHT_MODEL = 'deepseek/deepseek-v4.1-flash-1214'
const LIGHT_FALLBACK_MODEL = 'anthropic/claude-haiku-5.5'

// These calls read customers' content, and an open model is also hosted in countries the privacy
// policy does not name: the global route is held to hosts in the United States. A regional route
// already keeps to its region, with hosts of its own.
const LIGHT_GLOBAL_HOSTS = ['deepinfra', 'fireworks/us', 'inference-net/fp8/us', 'morph/fp8', 'together/us', 'wafer/us', 'anthropic']

export function lightModel(region: AiRegion = 'global') {
    return createOpenAICompatible({
        name: 'openrouter',
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: openRouterApiBase(region),
        supportsStructuredOutputs: true,
        transformRequestBody: body => ({
            ...body,
            models: [LIGHT_MODEL, LIGHT_FALLBACK_MODEL],
            // Left on, its thinking spends a title's 60 tokens and the answer comes back empty.
            reasoning: { enabled: false },
            ...(region === 'global' && { provider: { only: LIGHT_GLOBAL_HOSTS } }),
        }),
    })(LIGHT_MODEL)
}

const REGION_NAMES: Record<Exclude<AiRegion, 'global'>, string> = { eu: 'Europe', us: 'United States' }

const MODEL_NOT_IN_REGION_ERROR = 'rerun_model_not_in_region'

// A model none of the route's providers serve: a sentence the chat shows as it is, in the OpenAI error
// shape the engine reads, and a 403 it neither retries nor takes for an overloaded provider.
export async function notInRegionAnswer(upstream: Response, region: AiRegion): Promise<Response | null> {
    if (region === 'global' || upstream.status !== 404) return null
    if (!isNotInRegionError(await upstream.clone().text().catch(() => ''))) return null
    const message = `This model is not offered in ${REGION_NAMES[region]}. Pick another model, or change the region in Settings › Privacy.`
    return Response.json({ error: { message, code: MODEL_NOT_IN_REGION_ERROR } }, { status: 403 })
}

// What a box sends `/api/llm`, which sits outside the proxy's size cap since images travel inline.
// Past what any provider takes in one request, the hub does not read on.
const MAX_CHAT_REQUEST_BYTES = 50 * 1024 * 1024

export async function readChatRequest(req: Request): Promise<Record<string, unknown> | Response> {
    try {
        const text = await readTextCapped(req, MAX_CHAT_REQUEST_BYTES)
        if (text === null) return Response.json({ error: 'Request too large' }, { status: 413 })
        return JSON.parse(text) as Record<string, unknown>
    } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }
}
