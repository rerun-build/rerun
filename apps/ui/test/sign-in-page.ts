import { SIGN_IN_OUTCOME_KEY, type SettledSignIn } from '@/lib/oauth/sign-in-window'

// What a callback's page leaves in the sign-in window for it to show.
const remembers = (outcome: SettledSignIn) => `sessionStorage.setItem("${SIGN_IN_OUTCOME_KEY}", ${JSON.stringify(JSON.stringify(outcome))})`

export const connected = (account: string) => remembers({ state: 'connected', account })
export const refused = (reason: string) => remembers({ state: 'failed', reason })
