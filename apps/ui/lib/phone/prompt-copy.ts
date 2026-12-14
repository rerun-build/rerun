import { unitHash } from '@/lib/experiments/unit-hash'

// The A/B test on what the prompt promises, drawn from the account: half read the sentence that
// asked for the number until now (`results`), half the one about a coworker that never sits
// waiting on them (`unblock`). Whichever gets more numbers verified stays. The key carries its
// version: changing it is what redraws everyone.
export const PHONE_COPY_EXPERIMENT = 'phone_copy_v1'

// The PostHog property the arm is read under, on events and on the person.
export const PHONE_COPY_PROPERTY = 'ab_phone_copy'

export type PhoneCopyArm = 'results' | 'unblock'

export function phoneCopyArm(userId: string): PhoneCopyArm {
    return unitHash(`${PHONE_COPY_EXPERIMENT}:${userId}`) < 0.5 ? 'results' : 'unblock'
}
