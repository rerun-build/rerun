import { seedCompanyBrainAction } from '@/app/api/_actions/brain-seed.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// An empty Brain filled from the company's website, as the web's "Fill from my site".
export const POST = apiRoute(mobileApi.seedBrain, { auth: 'member' }, async ({ body }) => {
    const seeded = await seedCompanyBrainAction(body.website)
    if (!seeded.ok) throw new ApiError(400, seeded)
})
