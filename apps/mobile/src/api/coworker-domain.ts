import { mobileApi, type CoworkerDomainView } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchCoworkerDomain(caller: Caller): Promise<CoworkerDomainView> {
    return hub(mobileApi.getCoworkerDomain, caller)
}
