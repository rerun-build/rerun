'use server'

import { assertSessionInWorkspace, deniedCode, type DeniedCode } from '@/app/api/_auth/access'
import { decideRoutineOffer, readRoutineOffer } from '@/app/api/_services/routine-offer.service'
import { refusal, refusalOf, type ActionRefusal } from '@/lib/i18n/action-error'

// The offer a conversation shows above its composer: only in the conversation the mission ran in.
export async function readRoutineOfferAction(sessionId: string): Promise<{ coworkerName: string } | null> {
    try {
        const session = await assertSessionInWorkspace(sessionId)
        return await readRoutineOffer(session.agent_id, sessionId)
    } catch {
        return null
    }
}

// `timezone` is the browser's: "every morning" is the person's morning.
export async function decideRoutineOfferAction(sessionId: string, decision: 'create' | 'dismiss', timezone: string): Promise<{ success: true; slug: string | null } | ({ success: false; answered?: true; denied?: DeniedCode } & ActionRefusal)> {
    try {
        // The conversation is checked without its machine: putting the offer away needs none.
        const session = await assertSessionInWorkspace(sessionId)
        const decided = await decideRoutineOffer(session.agent_id, sessionId, decision, { timezone })
        // Answered already, from another device or tab: nothing left to make.
        return decided ? { success: true, slug: decided.slug } : { success: false, answered: true, ...refusal('createScheduleFailed') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createScheduleFailed'), denied: deniedCode(err) }
    }
}
