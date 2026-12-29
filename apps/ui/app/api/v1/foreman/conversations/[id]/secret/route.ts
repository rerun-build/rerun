import { answerForemanSecretRequest } from '@/app/api/_services/secret-request.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.answerForemanSecretRequest, { auth: 'member' }, async ({ ctx, params, body }) => ({ vaultEntry: await answerForemanSecretRequest(ctx, params.id, body.values) }))
