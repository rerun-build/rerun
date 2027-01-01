import { boxHasCredits, productText } from '../brand/brand.js'

export class HttpError extends Error {
    status: number
    code?: string
    constructor(status: number, message: string, code?: string) {
        super(message)
        this.status = status
        this.code = code
        this.name = 'HttpError'
    }
}

// A file or folder that went away while it was being read, or whose parent became a file.
export function isPathGone(err: unknown): boolean {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR'
}

export const notFound = (what: string) => new HttpError(404, `${what} not found`)

export const badRequest = (message: string) => new HttpError(400, message)

export const conflict = (message: string) => new HttpError(409, message)

export const unauthorized = (message = 'Unauthorized') => new HttpError(401, message)

export const agentDisabled = () => new HttpError(403, 'This coworker is switched off and cannot run.')

export const setupPending = () => new HttpError(409, 'This coworker is still being set up. Its tasks can run once the setup is finished.')

// The code names the hold a scheduled run ran into, so the scheduler can tell a routine skip from
// a failure without reading the HTTP status.
export const coworkerBusy = () => new HttpError(409, 'Another run of this coworker is live and it drives a screen; the scheduled run waits for it to end.', 'coworker_busy')
export const screenBusy = () => new HttpError(409, 'This coworker is using its screen. Run the task once it is done.', 'screen_busy')
export const conversationInUse = () => new HttpError(409, 'The conversation this routine carries on is busy; the scheduled run waits for its turn to end.', 'conversation_busy')

export const subscriptionLimited = () => new HttpError(429, "This coworker's subscription has hit its usage limit; automated runs are paused until it resets or a backup is free.", 'subscription_limited')

export const budgetExhausted = () => new HttpError(402, boxHasCredits() ? productText('Rerun credits used up; automated runs on Rerun models are paused until they reset or you add credits.') : 'This coworker has no AI to run on; its automated runs are paused.', 'budget_latched')

export const checkinsDisabled = () => new HttpError(403, 'The check-ins of the Chief of Staff are switched off on this box.', 'checkins_disabled')

export const checkinBusy = () => new HttpError(409, 'The Chief of Staff is already checking in; this one waits for it to end.', 'checkin_busy')

export const promiseCapReached = () => new HttpError(429, 'The Chief of Staff already came back to its own routines as often as it may today.', 'promise_cap')
