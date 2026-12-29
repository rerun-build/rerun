import { mobileApi } from '@rerun/contracts'

import { createCoworkerCopyLink, planCoworkerCopy } from '@/app/api/_services/agent-share.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.planCoworkerCopy, { auth: 'member' }, async ({ ctx, params }) => planCoworkerCopy(ctx, params.id))

export const POST = apiRoute(mobileApi.createCoworkerCopyLink, { auth: 'member' }, async ({ ctx, params, body }) => createCoworkerCopyLink(ctx, [params.id], body.include))
