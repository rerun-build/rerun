import { clipOnWord, messagePreview, parseThreadNote, type MessageAuthor } from '@rerun/contracts'
import { listMembers } from '../../db/repos/members.js'
import { extractText } from '../../db/repos/messages.js'
import { untoldReactions, type PersonReaction } from '../../db/repos/reactions.js'

const EXCERPT_MAX = 120

const INTRO = `Reactions people set on messages of this conversation since your last turn, oldest first. Each one is something they told you: on a proposal or a question of yours, 👍 is a yes and 👎 a no. Take them into account before you answer, and mention them only when it helps.`

function messageNamed({ role, authorId, memberId, contentJson }: PersonReaction): string {
    const text = extractText(JSON.parse(contentJson))
    // A note the coworker posted from another conversation is stored as a message of the user, but it is its own.
    const note = parseThreadNote(text)
    const whose = role === 'assistant' || note ? 'your message' : authorId === memberId ? 'their own message' : 'a message of the conversation'
    const excerpt = clipOnWord(messagePreview(note?.text ?? text), EXCERPT_MAX)
    return excerpt ? `${whose} "${excerpt}"` : whose
}

// Told with the next turn and stored with it: a reaction starts no run, and the history the model reads
// back stays the same from one turn to the next.
export async function reactionsBlock(agentId: string, sessionId: string, author: MessageAuthor | undefined, replaced?: string): Promise<string> {
    const reactions = await untoldReactions(agentId, sessionId, replaced)
    if (reactions.length === 0) return ''
    const names = new Map((await listMembers()).map(member => [member.id, member.name]))
    const nameOf = (id: string) => names.get(id) ?? (id === author?.id ? (author.name ?? 'the user') : 'a member of the workspace')
    return [INTRO, ...reactions.map(reaction => `- ${reaction.emoji} from ${nameOf(reaction.memberId)} on ${messageNamed(reaction)}`)].join('\n')
}
