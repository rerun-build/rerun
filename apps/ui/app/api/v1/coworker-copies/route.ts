import { mobileApi } from '@rerun/contracts'

import { createCoworkerCopyLink } from '@/app/api/_services/agent-share.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.createTeamCopyLink, { auth: 'member' }, async ({ ctx, body }) => createCoworkerCopyLink(ctx, body.agentIds, body.include))
