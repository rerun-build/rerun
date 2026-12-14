import { isComplete, stepsOf, type GettingStartedProgress, type GettingStartedStepId } from '@/lib/onboarding/getting-started'

// What each step is, said to the Chief of Staff, then how it gets it done in a conversation with what
// it holds there: `panels` when open_settings opens the panel it names, which only the web app draws.
const STEP_NOTES: Record<GettingStartedStepId, [what: string, how?: (panels: boolean) => string]> = {
    ai_provider: ['plug in their own AI subscription or an API key', panels => `, from the AI providers panel${panels ? ' (open_settings on ai_providers)' : ''}`],
    work_tool: ['connect a work tool to one of their coworkers (LinkedIn, WhatsApp, Gmail, the app they use most), so it works where they work', () => ': from that coworker, with the tools you hold to connect an app'],
    invite: ['invite a teammate', () => ': ask for the addresses with ask_user, then invite_members with the ones they confirm'],
    phone: ['verify their phone number', () => ', from their account'],
    mobile_app: ['install the Rerun mobile app', () => ', from the QR code of the menu of the board'],
}

// Where the plan card is drawn, the AI subscription is led to through it rather than the panel.
const AI_PROVIDER_THROUGH_CARD = ': call offer_subscription with moment first_coworker, the card that lists the plans this workspace can use and opens AI providers on the one they pick'

// The checklist the board shows, said to the Chief of Staff while it is not finished: the steps done,
// the one to lead to next, and how to lead without turning every answer into a sales pitch. A
// check-in talks to nobody and holds none of the tools a step is done with: it is told what the
// step is, never how.
//
// `planCard`: the turn is read where the plan card is drawn (drawsPlanCard). `firstCoworker`: the
// workspace already has one, so the card that follows the first is behind it. `offerDeclined`: they
// answered "Not now" to that card, so the AI subscription is no longer a step to lead them to; only the
// one relaunch on a low credit brings it back (subscriptionRelaunchBlock).
export function checklistBlock(
    progress: GettingStartedProgress | null | undefined,
    { checkin = false, planCard = false, offerDeclined = false, panels = true, firstCoworker = false }: { checkin?: boolean; planCard?: boolean; offerDeclined?: boolean; panels?: boolean; firstCoworker?: boolean } = {},
): string | null {
    if (!progress || isComplete(progress)) return null
    const steps = stepsOf(progress)
    const next = steps.find(step => !progress[step.id] && !(offerDeclined && step.id === 'ai_provider'))
    if (!next) return null
    const note = (id: GettingStartedStepId) => (checkin ? STEP_NOTES[id][0] : `${STEP_NOTES[id][0]}${planCard && id === 'ai_provider' ? AI_PROVIDER_THROUGH_CARD : (STEP_NOTES[id][1]?.(panels) ?? '')}`)
    const done = steps.filter(step => progress[step.id]).map(step => note(step.id))
    const lead = checkin
        ? ['It is theirs to do, in a conversation with you: suggest it in your message only when it is the most useful thing to tell them today.']
        : [
              'Lead them there, one step at a time: once what they asked for is handled, offer that next step in one line, never the whole list, and never instead of answering them. When they say not now, drop it for this conversation.',
              'When you tell them you will come back to it later, create in the same turn a routine of your own with schedule_create and checkIn set to true for that day.',
          ]
    const offerAtFirstCoworker = planCard && !checkin && !offerDeclined && !firstCoworker && !progress.ai_provider ? FIRST_COWORKER_OFFER : null
    return [`This workspace is still getting started: ${done.length} of ${steps.length} steps of its checklist are done.`, done.length ? `Done: ${done.join('; ')}.` : null, `The next step: ${note(next.id)}.`, ...lead, offerAtFirstCoworker].filter(Boolean).join('\n')
}

// Before the first coworker runs its setup on the Rerun credit, not once the credit is gone.
const FIRST_COWORKER_OFFER =
    'As soon as create_agent, install_template or install_shared_agent gives them their first coworker, call offer_subscription with moment first_coworker in that same reply, before its setup runs, with one line saying their coworkers can run on the AI plan they already pay for instead of their Rerun credit. The card names the plans this workspace can use: never list them yourself, and call it once.'

// The one relaunch, on a turn the person is in: a check-in talks to nobody.
export function subscriptionRelaunchBlock(relaunch: boolean | undefined): string | null {
    if (!relaunch) return null
    return 'Their Rerun credit is running low, and their coworkers still run on it: they said "Not now" to running them on their own AI plan. Once in this reply, right after answering what they asked, call offer_subscription with moment low_credit, with one line saying their coworkers can go on on that plan. It is the last time you offer it.'
}
