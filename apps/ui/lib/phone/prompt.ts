import type { PhoneStatus } from './verification'

export type PhonePromptState = {
    blocked: boolean
    whiteLabel: boolean
    firstCoworker: boolean
    subscriptionStatus: string | null | undefined
    onboarded: boolean
    phoneStatus: PhoneStatus | null
    dismissed: boolean
}

// The number is asked of a trial only: the trial's WhatsApp messages are what it is for, and its copy
// says so. Once, after the first coworker, and never over a journey already holding the screen.
export function shouldAskForPhone(state: PhonePromptState): boolean {
    return (
        !state.blocked &&
        !state.whiteLabel &&
        state.firstCoworker &&
        state.subscriptionStatus === 'trialing' &&
        state.onboarded &&
        state.phoneStatus !== null &&
        state.phoneStatus !== 'verified' &&
        !state.dismissed
    )
}
