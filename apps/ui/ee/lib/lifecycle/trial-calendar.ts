// The trial's calendar, shared by its emails and its WhatsApp messages. Three subjects make a trial
// pay off (an AI plugged in, a work tool connected, a teammate invited), and each has a WhatsApp
// message and an email. The WhatsApp message goes first: about half of them are read. The email on the
// same subject goes only when WhatsApp cannot carry it, or a day after the message if the action is
// still not done, never both within a day.
import { LAST_ACTION_DAY } from '@/lib/whatsapp/trial-sequence-decide'
import { isTemplateApproved, type WhatsAppTemplateKey } from '@/lib/whatsapp/templates'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

export const WHATSAPP_HEAD_START_MS = DAY_MS

// The WhatsApp messages of the actions go out on the first days of a trial only. A message still not
// sent by then never will be (a send that failed, a reply that stopped the sequence, a slot another
// message took): the email carries the subject instead.
const WHATSAPP_ACTIONS_MS = (LAST_ACTION_DAY + 1) * DAY_MS

export type TrialSubject = 'ai' | 'tool' | 'team'

export const TRIAL_SUBJECTS: Record<TrialSubject, { step: 'ai_provider' | 'work_tool' | 'invite'; whatsapp: WhatsAppTemplateKey }> = {
    ai: { step: 'ai_provider', whatsapp: 'trial_connect_ai' },
    tool: { step: 'work_tool', whatsapp: 'trial_connect_channels' },
    team: { step: 'invite', whatsapp: 'trial_invite_team' },
}

export type TrialCalendarFacts = {
    // The getting-started rows of the workspace: the steps done.
    stepsDone: ReadonlySet<string>
    // Whether a marketing WhatsApp can reach this person at all.
    whatsappReachable: boolean
    // When each WhatsApp template went to this person during the trial.
    whatsappSent: ReadonlyMap<string, Date>
    trialStartedAt: Date | null
}

/**
 * When the email on a subject is due: at its own moment (`at`) when WhatsApp cannot carry the
 * subject, a day after the WhatsApp message otherwise, never once the action is done, and not before
 * the days of the WhatsApp actions are over while the message it waits for has yet to go.
 */
export function subjectEmailAt(facts: TrialCalendarFacts, subject: TrialSubject, at: Date): Date | null {
    const { step, whatsapp } = TRIAL_SUBJECTS[subject]
    if (facts.stepsDone.has(step)) return null
    const sentAt = facts.whatsappSent.get(whatsapp)
    if (sentAt) return new Date(Math.max(at.getTime(), sentAt.getTime() + WHATSAPP_HEAD_START_MS))
    if (facts.whatsappReachable && isTemplateApproved(whatsapp)) {
        if (!facts.trialStartedAt) return null
        return new Date(Math.max(at.getTime(), facts.trialStartedAt.getTime() + WHATSAPP_ACTIONS_MS))
    }
    return at
}
