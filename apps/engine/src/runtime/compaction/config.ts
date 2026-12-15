export const COMPACTION_TRIGGER_RATIO = 0.75
// The window alone is a poor trigger on an API model: a 922k tier would carry 690k tokens of
// history before its first summary, and every step pays that history again.
export const COMPACTION_MAX_TRIGGER_TOKENS = 150_000
// A subscription bills no token, but every turn past this size is slower, closer to the plan's limits,
// and a CLI carrying a million-token window compacted at 750,000: a summary at this size keeps what
// matters and `conversation_search` reaches the rest.
export const COMPACTION_CLI_MAX_TRIGGER_TOKENS = 200_000
// A model billed at a higher rate past a prompt size (`MODEL_PRICE_STEP_TOKENS`) is compacted this far
// under it: the next step adds what the last one returned, and the estimate is a tenth off.
export const COMPACTION_PRICE_STEP_MARGIN_TOKENS = 10_000
export const COMPACTION_TAIL_TOKEN_BUDGET = 20_000
export const COMPACTION_SUMMARY_TEXT_TOKENS = 10_000
// Added by the engine to the summary, out of the messages it replaces (`summary-appendix.ts`).
export const COMPACTION_IDENTIFIER_CHARS = 7_000
export const COMPACTION_USER_WORDS_TOKENS = 6_000
// A reasoning model counts its thought in what it writes: MiniMax-M4 thought for 15,000 tokens before a
// summary of 6,500, and the room kept for the text alone left it nothing to write it with (RER-719).
export const COMPACTION_SUMMARY_OUTPUT_TOKENS = 32_000
export const COMPACTION_CHARS_PER_TOKEN = 4
// What the summary reads nearly fills the window, so it is counted denser than the estimate: JSON,
// code or a non-Latin script runs under four characters to the token, and a summary that overflows
// leaves the history uncompacted on every turn.
export const COMPACTION_SUMMARY_INPUT_CHARS_PER_TOKEN = 3
export const COMPACTION_PRUNE_OUTPUT_CHAR_THRESHOLD = 2_000
// A conversation left for longer than its cache lives (five minutes or an hour) is read again in full by
// its next turn. Shortly before the cache runs out (nine tenths of its lifetime, less a minute: the
// lifetime runs from the start of the last request, and the summary itself takes a while), a conversation past this share of its threshold, and past this
// size, is summarised while the provider still reads it from the cache (`idle-compaction.ts`). One
// large conversation in three comes back after such a pause (prod, 01-15/12/2026): under 60,000 tokens,
// the summaries nobody reads cost more than the rewrites the others save.
export const COMPACTION_IDLE_SHARE_OF_CACHE_LIFETIME = 0.9
export const COMPACTION_IDLE_MARGIN_MS = 60_000
export const COMPACTION_IDLE_THRESHOLD_SHARE = 0.5
export const COMPACTION_IDLE_MIN_TOKENS = 60_000
