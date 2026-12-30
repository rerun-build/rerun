import { HITL_TOOL_NAMES, type HitlToolName } from '../../../tools/builtin/hitl.js'
import type { TurnOrder } from '../../turn-order.js'
import type { LoadedAgent } from '../../types.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

type TurnClosers = { cards: readonly HitlToolName[]; skillPropose: boolean }

// The one place in the prompt that says whether the message or the calls closing the turn come
// first. Each card's own description points here, or repeats it for a model that writes its message
// first (cardCallTiming), and every other text says what goes in the message and in the card, never
// which comes first.
function turnOrderNote(order: TurnOrder, { cards, skillPropose }: TurnClosers): string {
    const message = 'your message, complete: the full result when you deliver one, what you found, why you ask and, in full, what the card asks about when you ask something'
    const calls = [skillPropose ? 'skill_propose, when you propose a skill' : '', cards.length ? `at most one card that asks the user something (${cards.join(', ')})` : ''].filter(Boolean)
    const numbered = (steps: string[]) => steps.map((step, i) => `${i + 1}) ${step}`).join('; ')
    if (order === 'call-first') {
        return `On this runtime a message written before a call does not reach the user as your message: it ends your turn before the call is made, or is folded away as a working note. A turn therefore ends in this order, the calls first: ${numbered([...calls, `${message}, as the last thing you write`])}.`
    }
    return `A turn ends in this order, your message first: ${numbered([message, ...calls])}. When the turn ends on one of these calls, make it in the same reply as your message, right after it: a reply that stops at the message never sends the card you meant to send. Nothing comes after the last of them: your message has already reached the user, and writing it again shows it twice.`
}

function turnClosers(agent: LoadedAgent, tools: LoadedAgent['config']['tools'], learns: boolean, takeover: boolean, computersLinked: boolean, computerLink: boolean, vaultSignIn: boolean, teamRequests: boolean, healthAsk: boolean, paidDataShown: boolean): TurnClosers {
    const { selfImprovement, paidDataAlwaysAllow } = agent.config
    const offered: Record<HitlToolName, boolean> = {
        ask_user: tools.askUser,
        request_approval: tools.requestApproval,
        suggest_service: tools.suggestService,
        request_secret: tools.requestSecret,
        request_mcp_sign_in: (learns && selfImprovement.allowToolInstall) || vaultSignIn,
        request_takeover: takeover,
        request_spend: paidDataShown && tools.requestApproval && !paidDataAlwaysAllow,
        request_computer_access: computersLinked,
        request_computer_link: computerLink,
        request_feature: teamRequests,
        request_health_data: healthAsk,
    }
    return {
        cards: HITL_TOOL_NAMES.filter(name => offered[name]),
        skillPropose: tools.skills && agent.config.skillWriting && learns,
    }
}

export const turnOrderSection: PromptSection = ({ agent, tools, learns, order, conversational, takeover, computers, computerLink, vaultSignIn, teamRequests, healthAsk, paidDataShown }) => {
    if (!conversational) return ''
    const closers = turnClosers(agent, tools, learns, takeover, computers !== null, computerLink, vaultSignIn, teamRequests, healthAsk, paidDataShown)
    return closers.cards.length > 0 || closers.skillPropose ? section('turn_order', turnOrderNote(order, closers)) : ''
}
