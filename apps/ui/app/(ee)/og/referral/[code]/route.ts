import { readYearCard } from '@/app/api/_services/account-year.service'
import { codeOwner } from '@/ee/services/referral-attach.service'
import { referralCardSigned, signedYearCardQuery } from '@/lib/account/year-card'
import { captureOgCard, OG_VERSION, ogFallbackResponse, readOgRequest } from '@/lib/og/capture'
import { BILLING_ENABLED } from '@rerun/cloud/billing'

export const runtime = 'nodejs'

// The link preview of a referral link the card of the year shared (`?c=`): that card, once the year of
// the member it belongs to has runs to show. Any other link, a code typed by hand included, gets the
// app's own card, before anything of the member is read.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
    if (!BILLING_ENABLED) return ogFallbackResponse(req)
    const code = (await params).code.toLowerCase()
    if (!referralCardSigned(code, new URL(req.url).searchParams.get('c'))) return ogFallbackResponse(req)
    const owner = await codeOwner(code)
    const card = owner && { workspaceId: owner.workspace_id, userId: owner.user_id }
    if (!card || !(await readYearCard(card))) return ogFallbackResponse(req)

    const { format, fresh } = readOgRequest(req)
    return captureOgCard({
        req,
        renderPath: `/render/year-card?${signedYearCardQuery(card)}&v=${OG_VERSION}`,
        cacheKey: `referral:${owner.code}:${format}:${OG_VERSION}`,
        format,
        fresh,
        label: 'referral',
    })
}
