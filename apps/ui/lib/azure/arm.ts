import 'server-only'

// Azure Resource Manager, with the token of the person who signed in with Microsoft: what Rerun reads
// and creates in their subscription to set a Foundry resource up. The token never outlives the set-up.
// Paths and versions read off `@azure/arm-cognitiveservices` 9.0.0 and measured on a test subscription
// (17/12/2026); Claude needs `modelProviderData`, taken from api-version 2026-09-01 on.

const COGNITIVE_SERVICES_VERSION = '2026-11-01'
const SUBSCRIPTIONS_VERSION = '2022-12-01'
const RESOURCE_GROUPS_VERSION = '2021-04-01'
const PROVIDERS_VERSION = '2021-04-01'
const COGNITIVE_SERVICES = 'Microsoft.CognitiveServices'

export function azureArmUrl(): string {
    return (process.env.RERUN_AZURE_ARM_URL || 'https://management.azure.com').replace(/\/+$/, '')
}

export class ArmError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string
    ) {
        super(message)
        this.name = 'ArmError'
    }
}

type ArmBody = { error?: { code?: string; message?: string } }

async function arm<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
    const url = path.startsWith('http') ? path : `${azureArmUrl()}${path}`
    const res = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) })
    const text = await res.text()
    const json = (text ? JSON.parse(text) : {}) as T & ArmBody
    if (!res.ok) throw new ArmError(res.status, json.error?.code ?? String(res.status), json.error?.message ?? res.statusText)
    return json
}

async function armPages<T>(token: string, path: string): Promise<T[]> {
    const items: T[] = []
    let next: string | undefined = path
    while (next) {
        const page: { value?: T[]; nextLink?: string } = await arm(token, 'GET', next)
        items.push(...(page.value ?? []))
        next = page.nextLink
    }
    return items
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export type AzureSubscription = { id: string; name: string }

export async function listSubscriptions(token: string): Promise<AzureSubscription[]> {
    const subscriptions = await armPages<{ subscriptionId: string; displayName: string; state: string }>(token, `/subscriptions?api-version=${SUBSCRIPTIONS_VERSION}`)
    return subscriptions.filter(subscription => subscription.state === 'Enabled').map(subscription => ({ id: subscription.subscriptionId, name: subscription.displayName }))
}

export type AzureAccount = { name: string; resourceGroup: string; region: string; endpoint: string; provisioningState: string }

type ArmAccount = { id: string; name: string; kind: string; location: string; properties?: { provisioningState?: string; customSubDomainName?: string; endpoints?: Record<string, string> } }

const resourceGroupOf = (id: string) => /\/resourceGroups\/([^/]+)/i.exec(id)?.[1] ?? ''

function accountOf(account: ArmAccount): AzureAccount {
    const subdomain = account.properties?.customSubDomainName ?? account.name
    return { name: account.name, resourceGroup: resourceGroupOf(account.id), region: account.location, endpoint: account.properties?.endpoints?.['AI Foundry API']?.replace(/\/+$/, '') ?? `https://${subdomain}.services.ai.azure.com`, provisioningState: account.properties?.provisioningState ?? 'Unknown' }
}

// The subscription's Foundry resources (`AIServices`), the only kind that serves OpenAI and Anthropic models alike.
export async function listAiServicesAccounts(token: string, subscriptionId: string): Promise<AzureAccount[]> {
    const accounts = await armPages<ArmAccount>(token, `/subscriptions/${subscriptionId}/providers/${COGNITIVE_SERVICES}/accounts?api-version=${COGNITIVE_SERVICES_VERSION}`)
    return accounts.filter(account => account.kind === 'AIServices').map(accountOf)
}

const accountPath = (subscriptionId: string, resourceGroup: string, account: string) => `/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}/providers/${COGNITIVE_SERVICES}/accounts/${account}`

// A subscription that never had one is not registered for Cognitive Services: its first PUT would answer
// `MissingSubscriptionRegistration`.
export async function ensureProviderRegistered(token: string, subscriptionId: string, wait = sleep): Promise<void> {
    const path = `/subscriptions/${subscriptionId}/providers/${COGNITIVE_SERVICES}`
    const read = () => arm<{ registrationState?: string }>(token, 'GET', `${path}?api-version=${PROVIDERS_VERSION}`)
    if ((await read()).registrationState === 'Registered') return
    await arm(token, 'POST', `${path}/register?api-version=${PROVIDERS_VERSION}`)
    for (let attempt = 0; attempt < 20; attempt++) {
        await wait(3000)
        if ((await read()).registrationState === 'Registered') return
    }
}

export async function ensureResourceGroup(token: string, subscriptionId: string, resourceGroup: string, region: string): Promise<void> {
    await arm(token, 'PUT', `/subscriptions/${subscriptionId}/resourcegroups/${resourceGroup}?api-version=${RESOURCE_GROUPS_VERSION}`, { location: region })
}

export async function createAccount(token: string, subscriptionId: string, resourceGroup: string, name: string, region: string): Promise<AzureAccount> {
    const body = { location: region, kind: 'AIServices', sku: { name: 'S0' }, identity: { type: 'SystemAssigned' }, properties: { customSubDomainName: name, publicNetworkAccess: 'Enabled', allowProjectManagement: true } }
    return accountOf(await arm<ArmAccount>(token, 'PUT', `${accountPath(subscriptionId, resourceGroup, name)}?api-version=${COGNITIVE_SERVICES_VERSION}`, body))
}

export async function getAccount(token: string, subscriptionId: string, resourceGroup: string, name: string): Promise<AzureAccount> {
    return accountOf(await arm<ArmAccount>(token, 'GET', `${accountPath(subscriptionId, resourceGroup, name)}?api-version=${COGNITIVE_SERVICES_VERSION}`))
}

export type AzureUsage = { name: string; current: number; limit: number }

export async function listUsages(token: string, subscriptionId: string, region: string): Promise<AzureUsage[]> {
    const usages = await armPages<{ name: { value: string }; currentValue: number; limit: number }>(token, `/subscriptions/${subscriptionId}/providers/${COGNITIVE_SERVICES}/locations/${region}/usages?api-version=${COGNITIVE_SERVICES_VERSION}`)
    return usages.map(usage => ({ name: usage.name.value, current: usage.currentValue, limit: usage.limit }))
}

export type ArmCatalogModel = {
    format: string
    name: string
    version: string
    isDefaultVersion?: boolean
    lifecycleStatus?: string
    isMarketplaceRequired?: boolean
    capabilities?: Record<string, string>
    skus?: { name: string; usageName?: string; capacity?: { default?: number; maximum?: number } }[]
}

export async function listCatalog(token: string, subscriptionId: string, region: string): Promise<ArmCatalogModel[]> {
    const entries = await armPages<{ model: ArmCatalogModel }>(token, `/subscriptions/${subscriptionId}/providers/${COGNITIVE_SERVICES}/locations/${region}/models?api-version=${COGNITIVE_SERVICES_VERSION}`)
    return entries.map(entry => entry.model)
}

export type ArmDeployment = { name: string; model: string; format: string; version: string; sku: string; capacity: number; provisioningState: string; requestsPerMinute?: number; tokensPerMinute?: number }

type ArmDeploymentBody = { name: string; sku?: { name?: string; capacity?: number }; properties?: { provisioningState?: string; model?: { format?: string; name?: string; version?: string }; rateLimits?: { key: string; count: number; renewalPeriod: number }[] } }

function deploymentOf(deployment: ArmDeploymentBody): ArmDeployment {
    const perMinute = (key: string) => {
        const limit = deployment.properties?.rateLimits?.find(rate => rate.key === key)
        return limit ? Math.round((limit.count * 60) / (limit.renewalPeriod || 60)) : undefined
    }
    return {
        name: deployment.name,
        model: deployment.properties?.model?.name ?? deployment.name,
        format: deployment.properties?.model?.format ?? '',
        version: deployment.properties?.model?.version ?? '',
        sku: deployment.sku?.name ?? '',
        capacity: deployment.sku?.capacity ?? 0,
        provisioningState: deployment.properties?.provisioningState ?? 'Unknown',
        requestsPerMinute: perMinute('request'),
        tokensPerMinute: perMinute('token'),
    }
}

export async function listDeployments(token: string, subscriptionId: string, resourceGroup: string, account: string): Promise<ArmDeployment[]> {
    return (await armPages<ArmDeploymentBody>(token, `${accountPath(subscriptionId, resourceGroup, account)}/deployments?api-version=${COGNITIVE_SERVICES_VERSION}`)).map(deploymentOf)
}

// What Claude's publisher asks of whoever deploys it, on Foundry.
export type ModelProviderData = { industry: string; organizationName: string; countryCode: string }

export type DeploymentRequest = { name: string; format: string; model: string; version: string; sku: string; capacity: number; modelProviderData?: ModelProviderData }

export async function putDeployment(token: string, subscriptionId: string, resourceGroup: string, account: string, request: DeploymentRequest): Promise<ArmDeployment> {
    const body = { sku: { name: request.sku, capacity: request.capacity }, properties: { model: { format: request.format, name: request.model, version: request.version }, ...(request.modelProviderData ? { modelProviderData: request.modelProviderData } : {}) } }
    return deploymentOf(await arm<ArmDeploymentBody>(token, 'PUT', `${accountPath(subscriptionId, resourceGroup, account)}/deployments/${request.name}?api-version=${COGNITIVE_SERVICES_VERSION}`, body))
}

export async function listKeys(token: string, subscriptionId: string, resourceGroup: string, account: string): Promise<string> {
    const keys = await arm<{ key1?: string }>(token, 'POST', `${accountPath(subscriptionId, resourceGroup, account)}/listKeys?api-version=${COGNITIVE_SERVICES_VERSION}`)
    if (!keys.key1) throw new ArmError(403, 'NoKey', 'The resource returned no key.')
    return keys.key1
}
