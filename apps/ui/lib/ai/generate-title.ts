import type { AiRegion } from '@rerun/contracts'
import { generateText } from 'ai'

import { openrouter } from '@/lib/ai/openrouter'

// A first message is often one word shared by several languages ("Regisseur") or a short request
// above a long pasted text in another language: left to guess, the model picked German for a Dutch user.
export function sessionTitlePrompt(firstMessage: string): string {
    return `Generate a short, descriptive title (max 6 words) for a conversation that starts with this message. Write it in the language of the words the person wrote themselves, not of any text they pasted or quoted; when a single word or a name leaves the language unclear, keep their word as it is and never translate it. A message of one or two words is its own title, word for word. Never add a topic that is in neither their words nor the text they pasted. A short request such as "summarize this" or "what should I reply" is never the whole title: say what it is about, in the language of their words (an English request above a German email gets an English title). Reply with only the title, no quotes.\n\nMessage: ${firstMessage}`
}

// A first message can be a whole pasted document, and what the person wrote themselves opens or
// closes it: the model reads both ends rather than all of it.
const HEAD_CHARS = 1500
const TAIL_CHARS = 500

export function titleSeedOf(firstMessage: string): string {
    if (firstMessage.length <= HEAD_CHARS + TAIL_CHARS) return firstMessage
    return `${firstMessage.slice(0, HEAD_CHARS)}\n[...]\n${firstMessage.slice(-TAIL_CHARS)}`
}

export async function generateSessionTitle(firstMessage: string, region: AiRegion = 'global'): Promise<string> {
    const { text } = await generateText({
        model: openrouter('anthropic/claude-haiku-4.5', region),
        prompt: sessionTitlePrompt(titleSeedOf(firstMessage)),
        maxOutputTokens: 60,
        abortSignal: AbortSignal.timeout(15_000),
    })
    return text.trim().slice(0, 80)
}
