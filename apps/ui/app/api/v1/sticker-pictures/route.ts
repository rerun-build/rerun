import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { shrinkStickerPicture } from '@/lib/agents/sticker-picture.server'
import { mobileApi } from '@rerun/contracts'

export const runtime = 'nodejs'

export const POST = apiRoute(mobileApi.shrinkStickerPicture, { auth: 'user' }, async ({ body }) => shrinkStickerPicture(body.data))
