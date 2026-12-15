import type { LoadedAgent } from '../../types.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// The cards carry their own rules (options, approvals, apps, keys): the section keeps only what holds
// for every card.
const CARDS: [keyof LoadedAgent['config']['tools'], string][] = [
    ['askUser', 'ask_user for questions'],
    ['requestApproval', 'request_approval before a consequential or irreversible action'],
    ['suggestService', 'suggest_service for an app to connect'],
    ['requestSecret', 'request_secret for a key no catalog app covers'],
]

const CARD_RULES =
    "Each card exists only as a tool call: never write one as a tag in your message, since a tag like <ask_user> shows to the user as raw text and no card appears. One call carries every question, approval, app or key you need now, and your turn ends on it, in the order set in turn_order. The card never carries your explanation: what you found, why you ask and in full what it asks about go in your message, and a card sent without them leaves the user with a bare card and a question about a summary they never saw. Keep the card's lines to a few words. Wherever you make the call, the card shows at the bottom of the conversation, below your message, right above the box where the user types: when your message points to it, it is the card below, never the card above."

const coworkerAskingNote = (cards: string) => `When you need the user's input or go-ahead, a card asks for it: ${cards}. ${CARD_RULES}`

// A coworker reads the last two rules in what_the_user_sees, which the Chief of Staff does not get.
const foremanAskingNote = (cards: string, files: boolean) =>
    `When you need the user's input or go-ahead, a card asks for it: ${cards}. A question to the user is always such a card, never a sentence of your message ending in a question mark. ${CARD_RULES} What a card asks the user to review, approve or choose (a text, a plan, what a sub-coworker or a coworker produced) goes in full in the message the card goes out with${files ? ', its files in a card_file call of the same turn' : ''}, and again each time you send that card again. Having shown it a few messages earlier does not count.`

export const askingTheUserSection: PromptSection = ({ kind, tools }) => {
    const cards = CARDS.filter(([tool]) => tools[tool])
        .map(([, card]) => card)
        .join(', ')
    if (!cards) return ''
    return section('asking_the_user', kind === 'coworker' ? coworkerAskingNote(cards) : foremanAskingNote(cards, tools.cards))
}
