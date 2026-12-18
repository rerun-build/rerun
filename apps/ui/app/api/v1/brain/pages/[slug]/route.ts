import { deleteBrainPageAction, readBrainPageAction, saveBrainPageAction } from '@/app/api/_actions/brain.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getBrainPage, { auth: 'member' }, async ({ params }) => {
    const detail = await readBrainPageAction(params.slug)
    if (!detail) throw new ApiError(404, 'Page not found')
    return detail
})

// A page moved since `baseHash` answers 409: the app reads it again before writing.
export const PUT = apiRoute(mobileApi.saveBrainPage, { auth: 'member' }, async ({ params, body }) => {
    const { spaceId, ...input } = body
    const saved = await saveBrainPageAction(params.slug, input, spaceId ? { spaceId } : undefined)
    if (!saved.ok) throw new ApiError(saved.conflict ? 409 : 503, saved)
    return saved.detail
})

export const DELETE = apiRoute(mobileApi.deleteBrainPage, { auth: 'member' }, async ({ params }) => {
    const deleted = await deleteBrainPageAction(params.slug)
    if (!deleted.ok) throw new ApiError(503, deleted.error ?? 'Could not delete the page')
})
