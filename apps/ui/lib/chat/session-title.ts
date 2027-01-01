import { CONVERSATION_TITLE_MAX } from '@rerun/contracts'

const SEED_TITLE_MAX = 50

// The title a session row is created under. The hub replaces it with a generated one only while the
// row still carries it: a title that differs was chosen by a person.
export function seedSessionTitle(text: string | null | undefined): string {
    return text?.slice(0, SEED_TITLE_MAX) || 'New conversation'
}

const ENGINE_CALL_TITLE = /^from [^:\n]+: /
const ENGINE_CALL_TITLE_CUT_IN_NAME = /^from \S+$/

// The name the engine gives a thread one coworker opens on another, `from <caller>: <request>`, where
// the caller is its engine name (`nora`). That name holds no space and can be long enough for the seed
// title to stop before its `: `.
export function isEngineCallTitle(title: string): boolean {
    return ENGINE_CALL_TITLE.test(title) || (title.length === SEED_TITLE_MAX && ENGINE_CALL_TITLE_CUT_IN_NAME.test(title))
}

// The name a person gives a conversation, as it is written. An emoji the cut splits goes whole: half
// of one is text Postgres refuses.
export function conversationTitleOf(title: string): string {
    return title
        .trim()
        .slice(0, CONVERSATION_TITLE_MAX)
        .replace(/[\uD800-\uDBFF]$/, '')
}
