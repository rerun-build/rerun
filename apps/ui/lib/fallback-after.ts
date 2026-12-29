// What `promise` gives, or `fallback` once it fails or takes longer than `ms`: for a read that may go
// without, so a machine that hangs does not hold up what waits on it.
export function fallbackAfter<T>(promise: Promise<T>, fallback: T, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<T>(resolve => {
        timer = setTimeout(() => resolve(fallback), ms)
    })
    return Promise.race([promise.catch(() => fallback), late]).finally(() => clearTimeout(timer))
}
