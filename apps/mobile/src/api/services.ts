import { mobileApi, type ConnectTarget, type InstallResultView, type ResolvedService, type ServiceSearchResultView } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

// Without a query, the endpoint reads the catalog by category, `limit` apps from `offset`.
export async function browseServices(caller: Caller, agentId: string, page: { offset: number; limit: number }, signal?: AbortSignal): Promise<ServiceSearchResultView[]> {
    return hub(mobileApi.searchServices, { ...caller, signal, query: { agentId, ...page } })
}

export async function resolveServices(caller: Caller, agentId: string, services: { slug: string; reason?: string }[]): Promise<ResolvedService[]> {
    return hub(mobileApi.resolveServices, { ...caller, params: { id: agentId }, body: { services } })
}

export async function readService(caller: Caller, agentId: string, slug: string): Promise<ResolvedService> {
    return hub(mobileApi.getService, { ...caller, params: { id: agentId, slug } })
}

export async function installService(caller: Caller, agentId: string, slug: string, values: Record<string, string>, authMethodId?: string): Promise<InstallResultView> {
    return hub(mobileApi.installService, { ...caller, params: { id: agentId, slug }, body: { values, authMethodId } })
}

export async function connectService(caller: Caller, agentId: string, slug: string): Promise<ConnectTarget> {
    return hub(mobileApi.connectService, { ...caller, params: { id: agentId, slug } })
}

// The claim the sign-in ended with: the hub writes the token on the Box and flips the entry only now.
export async function claimServiceSignIn(caller: Caller, agentId: string, slug: string, claim: string): Promise<void> {
    await hub(mobileApi.claimServiceSignIn, { ...caller, params: { id: agentId, slug }, body: { claim } })
}

// `key` names one account of the app when the coworker holds several.
export async function uninstallService(caller: Caller, agentId: string, key: string): Promise<void> {
    await hub(mobileApi.uninstallService, { ...caller, params: { id: agentId, slug: key } })
}
