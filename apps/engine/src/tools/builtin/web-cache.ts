// The same search or the same page asked again in a conversation within 20 minutes gets the answer it
// got the first time, without a second call to the hub or to the site: a model that checks what it
// read, or two calls made at once, cost one. In memory, per conversation, the 20 latest answers.
const TTL_MS = 20 * 60 * 1000
const MAX_ANSWERS = 20
const MAX_CONVERSATIONS = 50

type Answer = { at: number; text: Promise<string> }

const conversations = new Map<string, Map<string, Answer>>()

// Said on an answer given again: the page may have changed since, and the coworker checking what it just
// published must know it is reading the earlier copy.
function seenBefore(ageMs: number): string {
    const minutes = Math.floor(ageMs / 60_000)
    return `[The same answer as ${minutes < 1 ? 'less than a minute' : minutes === 1 ? 'a minute' : `${minutes} minutes`} ago in this conversation: what it reads may have changed since.]\n`
}

export type WebCache = { read: (key: string, keeps: (text: string) => boolean, load: () => Promise<string>) => Promise<string> }

export function sessionWebCache(agentId: string, sessionId: string): WebCache {
    const conversation = `${agentId}:${sessionId}`
    return {
        // `keeps` says whether an answer is worth keeping: a failure is asked again next time.
        read: async (key, keeps, load) => {
            let answers = conversations.get(conversation)
            if (!answers) {
                answers = new Map()
                conversations.set(conversation, answers)
                if (conversations.size > MAX_CONVERSATIONS) conversations.delete(conversations.keys().next().value!)
            }
            const now = Date.now()
            for (const [stale, answer] of answers) if (now - answer.at >= TTL_MS) answers.delete(stale)
            const kept = answers.get(key)
            if (kept) return kept.text.then(text => `${seenBefore(now - kept.at)}${text}`)
            const answer: Answer = { at: Date.now(), text: load() }
            answers.set(key, answer)
            if (answers.size > MAX_ANSWERS) answers.delete(answers.keys().next().value!)
            try {
                const text = await answer.text
                if (!keeps(text) && answers.get(key) === answer) answers.delete(key)
                return text
            } catch (error) {
                if (answers.get(key) === answer) answers.delete(key)
                throw error
            }
        },
    }
}
