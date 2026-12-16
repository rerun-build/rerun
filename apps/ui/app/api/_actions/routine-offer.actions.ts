'use server'

import { getSessionEngineContext } from '@/app/api/_services/chat.service'
import { decideRoutineOffer, readRoutineOffer } from '@/app/api/_services/routine-offer.service'
import { refusal, refusalOf, type ActionRefusal, type SuccessResult } from '@/lib/i18n/action-error'

// The offer a conversation shows above its composer: only in the conversation the mission ran in.
export async function readRoutineOfferAction(sessionId: string): Promise<{ request: string } | null> {
    try {
        const ctx = await getSessionEngineContext(sessionId)
        return ctx ? await readRoutineOffer(ctx.agentId, sessionId) : null
    } catch {
        return null
    }
}

// `timezone` is the browser's: "every morning" is the person's morning.
export async function decideRoutineOfferAction(sessionId: string, decision: 'create' | 'dismiss', timezone: string): Promise<(SuccessResult & { slug?: string | null }) | ({ success: false } & ActionRefusal)> {
    try {
        const ctx = await getSessionEngineContext(sessionId)
        if (!ctx) return { success: false, ...refusal('createScheduleFailed') }
        const decided = await decideRoutineOffer(ctx.agentId, decision, { timezone })
        return decided ? { success: true, slug: decided.slug } : { success: false, ...refusal('createScheduleFailed') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createScheduleFailed') }
    }
}
