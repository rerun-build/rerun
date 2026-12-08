import { stdSerializers } from 'pino'

type LoggedError = ReturnType<typeof stdSerializers.err>

// What a failed model call carries besides its message: the whole request (system prompt,
// conversation, tools) and the provider's raw answer. pino copies every property of an error, so
// without this a dead key writes each conversation into the journal of the box.
const WITHHELD = ['requestBodyValues', 'responseBody', 'responseHeaders', 'errors'] as const

function withoutRequest(logged: LoggedError): LoggedError {
    if (typeof logged !== 'object' || logged === null) return logged
    const slim = logged as LoggedError & Record<string, unknown>
    for (const key of WITHHELD) delete slim[key]
    if (Array.isArray(slim.aggregateErrors)) slim.aggregateErrors = slim.aggregateErrors.map(withoutRequest)
    if (slim.lastError) slim.lastError = withoutRequest(slim.lastError as LoggedError)
    return slim
}

export function serializeLoggedError(err: Error): LoggedError {
    return withoutRequest(stdSerializers.err(err))
}
