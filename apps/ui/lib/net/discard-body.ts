import { bestEffort } from '@rerun/contracts'

// Lets go of the body of a response nobody reads, or of a stream taken from one. Never awaited: Next
// tees the body of a fetch, and cancelling one branch of a tee only settles once the other branch is
// cancelled too, so the await hangs the request until its maxDuration (RER-893).
export function discardBody(source: Response | ReadableStream): void {
    const body = source instanceof ReadableStream ? source : source.body
    if (body) bestEffort(body.cancel(), 'discard a response body')
}
