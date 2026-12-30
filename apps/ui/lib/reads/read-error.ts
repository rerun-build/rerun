import { RefusalError } from '@/hooks/useErrorText'

// A read the hub refused or never answered. A screen says the refusal in the reader's language.
// `generic` is not one: the read may go through again. `cause` is what kept the hub from answering, for
// the logs only.
export class HubReadError extends RefusalError {
    constructor(read: string, code: string, cause?: Error) {
        super(code === 'generic' ? {} : { code })
        this.name = 'HubReadError'
        this.message = `${read}: ${cause?.message ?? code}`
        this.cause = cause
    }
}

export const asError = (thrown: unknown): Error => (thrown instanceof Error ? thrown : new Error(String(thrown)))
