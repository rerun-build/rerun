import { sleep } from '@rerun/contracts'

export type RetryOptions<T> = {
    // One more attempt after each delay: two delays make three attempts at most.
    delaysMs: readonly number[]
    retryWhen?: (value: T) => boolean
    retryOnError?: (err: unknown) => boolean
    onRetryError?: (err: unknown, delayMs: number) => void
    wait?: (ms: number) => Promise<void>
}

// What the last attempt gives, a value or a throw, is what the caller gets.
export async function withRetry<T>(attempt: () => Promise<T>, { delaysMs, retryWhen = () => false, retryOnError = () => true, onRetryError, wait = sleep }: RetryOptions<T>): Promise<T> {
    for (const delayMs of delaysMs) {
        try {
            const value = await attempt()
            if (!retryWhen(value)) return value
        } catch (err) {
            if (!retryOnError(err)) throw err
            onRetryError?.(err, delayMs)
        }
        await wait(delayMs)
    }
    return attempt()
}
