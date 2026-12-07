import type { Instrumentation } from 'next'
import { readWorkspaceId } from '@/lib/workspace/host-workspace'
import { WORKSPACE_HEADER } from '@/lib/workspace/workspace-header'

// posthog-node only runs on Node: the edge build of this file must not pull it in, hence the dynamic
// imports behind the runtime check.
export async function register() {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    const [{ setBestEffortReporter, warnBestEffortFailure }, { captureServerException }] = await Promise.all([import('@rerun/contracts'), import('@rerun/analytics/server')])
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

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
    if (process.env.NEXT_RUNTIME !== 'nodejs') return
    const { captureServerException } = await import('@rerun/analytics/server')
    await captureServerException(error, {
        source: 'request',
        method: request.method,
        path: request.path.split('?')[0],
        route: context.routePath,
        route_type: context.routeType,
        digest: digestOf(error),
        workspace_id: readWorkspaceId(firstHeader(request.headers[WORKSPACE_HEADER])),
    })
}
