// Who a message to a team number wakes: the coworker its sender is listed with, else the coworkers
// that chose the chat it was written in (from the chats they read), else the number's default for
// anyone else, else nobody when the number ignores unlisted senders. A number with no default and
// no wish to ignore anyone wakes every coworker that holds it, as before routing existed. A sender
// with no number, as in some groups, is an unlisted one.

export type SenderRouting = {
    routes: { senderNumber: string; agentId: string }[]
    // A coworker that reads every chat chose none: it is not a route.
    chatRoutes: { chatId: string; agentId: string }[]
    unlistedAgentId: string | null
    ignoreUnlisted: boolean
}

function routedAgentIds(routing: SenderRouting, sender: string | null, chatId: string | null): string[] | 'everyone' {
    const listed = sender ? routing.routes.find(route => route.senderNumber === sender) : undefined
    if (listed) return [listed.agentId]
    const choosers = chatId ? routing.chatRoutes.filter(route => route.chatId === chatId).map(route => route.agentId) : []
    if (choosers.length > 0) return choosers
    if (routing.unlistedAgentId) return [routing.unlistedAgentId]
    if (routing.ignoreUnlisted) return []
    return 'everyone'
}

export function routedSubscribers<T extends { agent_id: string }>(subscribers: T[], routing: SenderRouting, sender: string | null, chatId: string | null = null): T[] {
    const agentIds = routedAgentIds(routing, sender, chatId)
    if (agentIds === 'everyone') return subscribers
    return subscribers.filter(subscriber => agentIds.includes(subscriber.agent_id))
}
