import { BILLING_ENABLED } from '@rerun/cloud/billing'

import { AuthorizationError } from '@/app/api/_auth/errors'

// ee/ is compiled into every build, so its actions answer a direct call on a self-hosted install too:
// there, every sale is refused before it reads the caller or reaches Stripe.
export function refuseWithoutBilling(): void {
    if (!BILLING_ENABLED) throw new AuthorizationError()
}
