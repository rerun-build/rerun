import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// The searches a Grok run asks the proxy for (`grokSearchFetch`), which xAI gives out account by account:
// when it leaves them out, the model sees no such tool and is told what to say.
const grokSearchNote = (paidData: boolean) => {
    const otherWays = paidData ? 'paid_data or a connected X app' : 'a connected X app'
    return `Your Grok subscription runs searches on X for you: posts by topic or by account, people, and the replies of a thread. Use them first for anything on X, before ${otherWays}: they cost no credit. If you have no X search, say in one line that this Grok account does not include it, then read X with ${otherWays}.`
}

export const grokSearchSection: PromptSection = ({ provider, tools, paidDataShown }) => (provider === 'grok' && tools.web ? section('grok_search', grokSearchNote(paidDataShown)) : '')
