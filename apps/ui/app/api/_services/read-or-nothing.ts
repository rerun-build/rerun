import { AppError } from '@/lib/i18n/action-error'

const NOTHING_TO_READ: ReadonlySet<string> = new Set(['noMachineYet', 'featureUnavailable'])

// `nothing` is the answer of a workspace without a machine or without the feature, never of a read that
// failed: that one is thrown, so the screen says so and offers to try again instead of reading as empty.
export async function readOrNothing<T>(read: () => Promise<T>, nothing: T): Promise<T> {
    try {
        return await read()
    } catch (err) {
        if (err instanceof AppError && NOTHING_TO_READ.has(err.code)) return nothing
        throw err
    }
}
