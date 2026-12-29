const SESSION_HEADER = 'CommandCode-Session-Id'
const COMMAND_CODE_HOST = /(^|\.)commandcode\.ai$/i

// Command Code, reached as a custom endpoint, refuses a request that does not name its conversation.
// Ours replaces the one its owner typed, a single value for all of them; left beside it under another
// case, fetch would join the two into one.
export function withConversationId(headers: Record<string, string>, baseUrl: string, sessionId: string): Record<string, string> {
    if (!URL.canParse(baseUrl) || !COMMAND_CODE_HOST.test(new URL(baseUrl).hostname)) return headers
    const others = Object.entries(headers).filter(([name]) => name.toLowerCase() !== SESSION_HEADER.toLowerCase())
    return { ...Object.fromEntries(others), [SESSION_HEADER]: sessionId }
}
