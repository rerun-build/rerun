import { sleep } from '@rerun/contracts'

// No 'server-only': the billing and onboarding readers that ask it also run from Trigger.dev tasks.
// OpenRouter's decision models (Jev) answer typed questions with calibrated probabilities rather than
// prose, in a few hundred milliseconds. The endpoint is alpha and `@ai-sdk/openai-compatible` does not
// know it, hence this hand-written fetch.
const DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions'
const ERROR_BODY_CHARS = 300

export type DecisionQuestion = { type: 'choice'; instructions: string; criteria: Record<string, string> }

export type DecisionAnswer = { choice?: unknown; confidence?: unknown; probabilities?: Record<string, unknown> }

export type DecisionsResponse<Answer> = { answers?: Record<string, Answer>; usage?: { input_tokens?: number; cost?: number } }

export type DecisionsRequestOptions = {
    timeoutMs: number
    attempts?: number
    retryDelayMs?: number
}

// Throws on a missing key, a timeout, or a refusal once the attempts are spent. Only a 429 or a 5xx is
// tried again, after `retryDelayMs` times the attempt number.
export async function requestDecisions<Answer>(model: string, state: unknown, questions: Record<string, unknown>, { timeoutMs, attempts = 1, retryDelayMs = 0 }: DecisionsRequestOptions): Promise<DecisionsResponse<Answer>> {
    const apiKey = process.env.OPENROUTER_API_KEY
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not configured')

    for (let attempt = 1; ; attempt++) {
        const response = await fetch(DECISIONS_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, state, questions }),
            signal: AbortSignal.timeout(timeoutMs),
        })
        const retryable = response.status === 429 || response.status >= 500
        if (retryable && attempt < attempts) {
            await sleep(retryDelayMs * attempt)
            continue
        }
        if (!response.ok) throw new Error(`Jev ${response.status}: ${(await response.text()).slice(0, ERROR_BODY_CHARS)}`)
        return (await response.json()) as DecisionsResponse<Answer>
    }
}

// For the readers that fall back on their own answer: null when there is no key, no answer in time or
// an answer of a shape it does not know, never a throw.
export async function decide(model: string, state: Record<string, unknown>, questions: Record<string, DecisionQuestion>, timeoutMs: number): Promise<Record<string, DecisionAnswer> | null> {
    try {
        const { answers } = await requestDecisions<DecisionAnswer>(model, state, questions, { timeoutMs })
        return answers && typeof answers === 'object' ? answers : null
    } catch {
        return null
    }
}
