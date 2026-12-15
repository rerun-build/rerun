import { AsyncLocalStorage } from 'node:async_hooks'

type Memo = Map<unknown, Map<unknown, unknown>>

const requestMemo = new AsyncLocalStorage<Memo>()

// React's `cache` shares a read between everything one render asks for, but does nothing in a route
// handler: a route that runs several guards read the caller's session once per guard. Inside
// `withRequestMemo`, a function wrapped by `memoizedPerRequest` runs once per argument for the whole
// handler; outside, it falls back to the function it was given (React's `cache` in a render).
export function withRequestMemo<T>(run: () => T): T {
    return requestMemo.run(new Map(), run)
}

export function memoizedPerRequest<R>(fn: () => R): () => R
export function memoizedPerRequest<A, R>(fn: (arg: A) => R): (arg: A) => R
export function memoizedPerRequest<A, R>(fn: (arg?: A) => R): (arg?: A) => R {
    return (arg?: A) => {
        const memo = requestMemo.getStore()
        if (!memo) return fn(arg)
        let byArg = memo.get(fn)
        if (!byArg) memo.set(fn, (byArg = new Map()))
        if (!byArg.has(arg)) byArg.set(arg, fn(arg))
        return byArg.get(arg) as R
    }
}
