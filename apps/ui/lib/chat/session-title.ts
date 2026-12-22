import { CONVERSATION_TITLE_MAX } from '@rerun/contracts'

// The title a session row is created under. The hub replaces it with a generated one only while the
// row still carries it: a title that differs was chosen by a person.
export function seedSessionTitle(text: string | null | undefined): string {
    return text?.slice(0, 50) || 'New conversation'
}

// The name a person gives a conversation, as it is written. An emoji the cut splits goes whole: half
// of one is text Postgres refuses.
export function conversationTitleOf(title: string): string {
    return title
        .trim()
        .slice(0, CONVERSATION_TITLE_MAX)
        .replace(/[\uD800-\uDBFF]$/, '')
}
