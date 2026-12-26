export function messageText(message: { parts: readonly { type: string; text?: string }[] }): string {
    return message.parts.map(part => (part.type === 'text' ? (part.text ?? '') : '')).join('')
}

type SpokenPartLike = { type: string; text?: string; state?: string }

// The part a running message ends on, for what the coworker is doing now. Data parts say nothing, and a
// model opens an empty text or reasoning part beside each tool call: closed without a word, it says
// nothing either, so the running tool before it stays the last thing said.
export function lastSpokenPart<P extends SpokenPartLike>(message: { parts: readonly P[] }): P | undefined {
    return message.parts.findLast(part => !part.type.startsWith('data-') && !((part.type === 'text' || part.type === 'reasoning') && !part.text && part.state !== 'streaming'))
}
