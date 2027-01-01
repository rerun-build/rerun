import { hitlKindOf, pendingApprovals, pendingQuestions, pendingSpend } from '@rerun/contracts'
import { clip } from '@/lib/apps/channel-conversation'

// A card the coworker raises in a conversation started in Teams, as an Adaptive Card: what can be answered
// with a click (an approval, a spend, a question with one choice) gets buttons, anything else a link to the
// conversation in the app, named after the workspace's brand. Pure.

type CardKind = 'approval' | 'spend' | 'question'

// What a button carries back, sealed: Teams hands it over as the person's client sent it. `shown` is the
// card's own text, for the answered card Teams puts in its place.
export type CardAction = { conversationId: string; toolCallId: string; kind: CardKind; decision: 'approve' | 'deny' | 'answer'; answer?: string; shown: string }

export type CardSealer = { seal: (text: string) => string; open: (sealed: string) => string }

const MAX_OPTION_BUTTONS = 5
const BUTTON_TEXT_MAX = 75
const SHOWN_MAX = 1200
const VERB = 'answer'

export function openCardAction(value: unknown, sealer: CardSealer): CardAction | null {
    const { action } = (value ?? {}) as { action?: { verb?: string; data?: { sealed?: unknown } } }
    if (action?.verb !== VERB || typeof action.data?.sealed !== 'string') return null
    try {
        return JSON.parse(sealer.open(action.data.sealed)) as CardAction
    } catch {
        return null
    }
}

const line = (text: string, more: object = {}) => ({ type: 'TextBlock', text, wrap: true, ...more })
const heading = (text: string) => line(text, { weight: 'Bolder' })
const note = (text: string) => line(text, { isSubtle: true, size: 'Small' })

type TeamsCard = { summary: string; content: object }

const adaptiveCard = (body: object[], actions: object[] = []) => ({ $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body, ...(actions.length ? { actions } : {}) })

type CardInput = { toolName: string; toolCallId: string; input: Record<string, unknown>; summary: string; conversationId: string; conversationUrl: string; brandName: string }

/**
 * The Teams message of a card. Null when the notification is no card at all. A card Teams cannot answer (a
 * key to give, an app to connect, several questions or several choices at once) still says what the coworker
 * waits for, with the way to answer it in the app.
 */
export function teamsCardOf({ toolName, toolCallId, input, summary, conversationId, conversationUrl, brandName }: CardInput, sealer: CardSealer): TeamsCard | null {
    const kind = hitlKindOf(toolName)
    if (!kind) return null
    const openInApp = { type: 'Action.OpenUrl', title: `Open in ${brandName}`, url: conversationUrl }

    const button = (title: string, action: Omit<CardAction, 'conversationId' | 'toolCallId' | 'shown'>, shown: string, style?: 'positive' | 'destructive') => ({
        type: 'Action.Execute',
        title: clip(title, BUTTON_TEXT_MAX),
        verb: VERB,
        data: { sealed: sealer.seal(JSON.stringify({ ...action, conversationId, toolCallId, shown: clip(shown, SHOWN_MAX) } satisfies CardAction)) },
        ...(style ? { style } : {}),
    })
    const yesOrNo = (kind: 'approval' | 'spend', shown: string) => [button('Approve', { kind, decision: 'approve' }, shown, 'positive'), button('Deny', { kind, decision: 'deny' }, shown, 'destructive'), openInApp]

    if (kind === 'approval') {
        const asked = pendingApprovals(input)
            .map(item => `- ${item.action}${item.detail ? `\n\n  ${item.detail}` : ''}`)
            .join('\n')
        return { summary: `I need an approval: ${summary}`, content: adaptiveCard([heading('I need an approval'), line(asked), note('Anyone in the organization can answer.')], yesOrNo('approval', asked)) }
    }

    if (kind === 'spend') {
        const spend = pendingSpend(input)
        const asked = `${spend.purpose}${spend.soFar ? `\n\n_${spend.soFar}_` : ''}`
        return { summary: `I need an approval to spend: ${spend.purpose}`, content: adaptiveCard([heading('I need an approval to spend'), line(asked), note(`Only a member of the ${brandName} workspace can approve a spend.`)], yesOrNo('spend', asked)) }
    }

    if (kind === 'question') {
        const questions = pendingQuestions(input)
        const single = questions.length === 1 ? questions[0] : null
        if (single && !single.multiple && single.options.length > 0 && single.options.length <= MAX_OPTION_BUTTONS) {
            const choices = single.options.map(option => button(option.label, { kind: 'question', decision: 'answer', answer: option.label }, single.question))
            return { summary: single.question, content: adaptiveCard([heading(single.question), note(`Pick one, or answer in ${brandName} with your own words.`)], [...choices, openInApp]) }
        }
        return { summary: `I have a question: ${summary}`, content: adaptiveCard([heading(questions.length > 1 ? 'I have a few questions' : 'I have a question'), line(questions.map(question => `- ${question.question}`).join('\n'))], [openInApp]) }
    }

    return { summary: `I need something only ${brandName} can give me: ${summary}`, content: adaptiveCard([heading(`I need something only ${brandName} can give me`), line(summary)], [openInApp]) }
}

const VERDICT: Record<Exclude<CardAction['decision'], 'answer'>, string> = { approve: 'Approved', deny: 'Denied' }

// The card once answered, buttons gone, saying who answered and how.
export function answeredCard(action: CardAction, who: string): object {
    const verdict = action.decision === 'answer' ? `Answered by ${who}: **${action.answer}**` : `${VERDICT[action.decision]} by ${who}`
    return adaptiveCard([line(action.shown), note(verdict)])
}

export function settledCard(action: CardAction): object {
    return adaptiveCard([line(action.shown), note('Already answered')])
}

export const cardAttachment = (content: object) => ({ contentType: 'application/vnd.microsoft.card.adaptive', content })

// What Teams takes in the HTTP answer to a click: a card in place of this one, or a line shown to whoever clicked.
export const cardReply = (content: object) => ({ statusCode: 200, type: 'application/vnd.microsoft.card.adaptive', value: content })
export const messageReply = (text: string) => ({ statusCode: 200, type: 'application/vnd.microsoft.activity.message', value: text })
export type InvokeReply = ReturnType<typeof cardReply> | ReturnType<typeof messageReply>
