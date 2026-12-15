import type { Instrumentation } from 'next'
import { readWorkspaceId } from '@/lib/workspace/host-workspace'
import { WORKSPACE_HEADER } from '@/lib/workspace/workspace-header'

// posthog-node only runs on Node: the edge build of this file must not pull it in, hence the dynamic
// imports behind the runtime check.
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    const [{ setBestEffortReporter, warnBestEffortFailure }, { captureServerException }, { installKeepAlive }] = await Promise.all([import('@rerun/contracts'), import('@rerun/analytics/server'), import('@/lib/net/keep-alive')])
    installKeepAlive()
    setBestEffortReporter((error, label, context) => {
        warnBestEffortFailure(error, label, context)
        void captureServerException(error, { ...context, source: label })
    })
}

function firstHeader(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value
}

function digestOf(error: unknown): string | undefined {
    const digest = (error as { digest?: unknown } | null)?.digest
    return typeof digest === 'string' ? digest : undefined
}

// An `AppError` an action let through: the product answering no (signed out, no access, a coworker
// that is gone), not the server failing. Told by its code rather than its class, which this module
// may load a second copy of. `generic` stays reported: it stands for a failure nobody named.
async function isRefusal(error: unknown): Promise<boolean> {
    const code = (error as { code?: unknown } | null)?.code
    if (typeof code !== 'string' || code === 'generic') return false
    const { isErrorCode } = await import('@/lib/i18n/action-error')
    return isErrorCode(code)
}

// The route is sent as its pattern, never the path asked for: a trigger's token, an invitation or an
// import key is a segment of it.
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    if (await isRefusal(error)) return
    const { captureServerException } = await import('@rerun/analytics/server')
    await captureServerException(error, {
        source: 'request',
        method: request.method,
        route: context.routePath,
        route_type: context.routeType,
        digest: digestOf(error),
        workspace_id: readWorkspaceId(firstHeader(request.headers[WORKSPACE_HEADER])),
    })
}
