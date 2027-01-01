// What a chat app (Slack, Teams, Telegram) shares about the conversation a message lands in, and what the
// coworker says back when it cannot take the message. Pure.

// A chat with no thread of its own (a DM, a Telegram chat) picks up where it stopped unless it went
// quiet for two hours.
const CONVERSATION_GAP_MS = 2 * 60 * 60_000

export function continuesConversation(lastMessageAt: string | null, now: Date): boolean {
    return !!lastMessageAt && now.getTime() - new Date(lastMessageAt).getTime() < CONVERSATION_GAP_MS
}

export function clip(text: string, max: number): string {
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

// A value written in an attribute of the tag that frames a message from outside: it can close neither.
export function frameAttribute(value: string): string {
    return value.replace(/["<>&\n\r]/g, ' ').slice(0, 200)
}

export function conversationTitle(text: string, fallback: string): string {
    const plain = text.replace(/\s+/g, ' ').trim()
    return plain.length > 80 ? `${plain.slice(0, 79)}…` : plain || fallback
}

/**
 * Everything the coworker says in a chat app names the app its workspace runs in: an agency's, for
 * its clients. `provider` names the app the slot is of; `startAgain` says how to open a conversation
 * when this one is archived, where the app has a way to.
 */
export function channelAnswers({ provider, brandName, startAgain }: { provider: string; brandName: string; startAgain?: string }) {
    return {
        paused(pauseReason: string | null): string {
            if (pauseReason === 'slots') return `I am paused: my ${provider} slot in ${brandName} is not paid for. Ask an admin to add one in Billing.`
            if (pauseReason === 'trial_payment_failed') return `I am paused: the payment for my ${provider} slot in ${brandName} failed. Ask an admin to check Billing.`
            return `I am paused while this ${brandName} workspace is paused. Ask an admin to bring it back.`
        },
        switchedOff: `I am switched off in ${brandName} right now. Ask an admin to turn me back on.`,
        // An archived conversation takes no new turn until a member restores it, in the app as in the chat.
        archived: `This conversation was archived in ${brandName}. Restore it there${startAgain ? `, or ${startAgain}` : ''}.`,
        limitReached: `I have reached my limit of requests for today. Try again tomorrow, or ask in ${brandName}.`,
        notStarted: 'I could not start on this one. Try again in a minute.',
        busy: 'I am still working on the previous message here. Send this again once I have answered it.',
    }
}
