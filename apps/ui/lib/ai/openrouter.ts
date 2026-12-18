import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { isNotInRegionError, openRouterApiBase, type AiRegion } from '@rerun/contracts'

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
