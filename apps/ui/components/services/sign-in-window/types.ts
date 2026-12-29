import type { SettledSignIn, SignInService } from '@/lib/oauth/sign-in-window'

type SignInOutcome = { state: 'waiting' } | SettledSignIn

export type SignInWindowProps = {
    // Null when the window no longer knows which app it was opened for.
    service: SignInService | null
    outcome: SignInOutcome
    onClose: () => void
}
