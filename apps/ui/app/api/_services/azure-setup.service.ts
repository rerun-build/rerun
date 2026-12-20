import 'server-only'
import { randomBytes } from 'node:crypto'
import { azureFormatOfModelFormat, isSameAzureResource, type AzureConfig } from '@rerun/contracts'
import { createAiConnection, listAiConnections, updateAiConnection, updateAiConnectionKeys } from '@/app/api/_services/ai-connection.service'
import { ArmError, createAccount, ensureProviderRegistered, ensureResourceGroup, getAccount, listAiServicesAccounts, listCatalog, listDeployments, listKeys, listSubscriptions, listUsages, putDeployment, type ArmDeployment, type AzureAccount, type AzureSubscription, type ModelProviderData } from '@/lib/azure/arm'
import { AZURE_RECOMMENDED_MODEL, azureOffer, isAzureChatModel, type AzureOfferModel } from '@/lib/azure/offer'
import { AppError } from '@/lib/i18n/action-error'
import type { BoxConnection } from '@/lib/engine/types'

// The Microsoft side of adding an Azure resource: what the signed-in person's subscriptions hold, what
// they may deploy, and the resource, deployments and key Rerun creates there before the machine gets the
// connection. Every call carries the ARM token of that sign-in; none of it is stored.

// A new resource is made in the EU, where GPT-5.4 mini runs in the Data Zone (decided 17/12/2026).
const AZURE_NEW_RESOURCE_REGION = 'swedencentral'
const RESOURCE_GROUP = 'rerun'

// The refusals Azure answers in words the person can act on. Measured: `InsufficientQuota` names the
// model's quota, `AuthorizationFailed` an account that may not write in the subscription.
export function armRefusal(err: unknown): AppError {
    if (err instanceof AppError) return err
    if (!(err instanceof ArmError)) return new AppError('azureSetupFailed', { reason: err instanceof Error ? err.message : String(err) })
    if (err.code === 'AuthorizationFailed' || err.code === 'LinkedAuthorizationFailed' || err.status === 403) return new AppError('azureForbidden')
    if (err.code === 'InsufficientQuota') return new AppError('azureNoQuota')
    if (err.status === 401) return new AppError('azureSignInExpired')
    return new AppError('azureSetupFailed', { reason: err.message })
}

export async function azureSubscriptions(token: string): Promise<AzureSubscription[]> {
    const subscriptions = await listSubscriptions(token)
    if (!subscriptions.length) throw new AppError('azureNoSubscription')
    return subscriptions
}

export async function azureResources(token: string, subscriptionId: string): Promise<AzureAccount[]> {
    return (await listAiServicesAccounts(token, subscriptionId)).filter(account => account.provisioningState === 'Succeeded')
}

export type AzureResourceChoice = { subscriptionId: string; account?: { name: string; resourceGroup: string; region: string } }

export async function azureModelOffer(token: string, choice: AzureResourceChoice): Promise<AzureOfferModel[]> {
    const region = choice.account?.region ?? AZURE_NEW_RESOURCE_REGION
    const [catalog, usages, deployments] = await Promise.all([listCatalog(token, choice.subscriptionId, region), listUsages(token, choice.subscriptionId, region), choice.account ? listDeployments(token, choice.subscriptionId, choice.account.resourceGroup, choice.account.name) : Promise.resolve([])])
    return azureOffer(catalog, usages, deployments)
}

// The resource the connection will reach: the one picked, or a new one, which Azure takes a minute to
// make. Called again until it reads `Succeeded`.
export async function azureProvision(token: string, choice: AzureResourceChoice & { creating?: { name: string } }): Promise<AzureAccount> {
    if (choice.account) return getAccount(token, choice.subscriptionId, choice.account.resourceGroup, choice.account.name)
    if (choice.creating) return getAccount(token, choice.subscriptionId, RESOURCE_GROUP, choice.creating.name)
    await ensureProviderRegistered(token, choice.subscriptionId)
    await ensureResourceGroup(token, choice.subscriptionId, RESOURCE_GROUP, AZURE_NEW_RESOURCE_REGION)
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            return await createAccount(token, choice.subscriptionId, RESOURCE_GROUP, `rerun-${randomBytes(4).toString('hex')}`, AZURE_NEW_RESOURCE_REGION)
        } catch (err) {
            if (!(err instanceof ArmError) || err.code !== 'CustomDomainInUse') throw err
        }
    }
    throw new AppError('azureSetupFailed', { reason: 'CustomDomainInUse' })
}

export type AzureDeployRequest = { subscriptionId: string; resourceGroup: string; account: string; models: AzureOfferModel[]; provider?: ModelProviderData }

export type AzureDeployResult = { model: string; ok: boolean; error?: string }

// Each model Rerun deploys is named after itself, so its name says what it is everywhere a model is picked.
export async function azureDeploy(token: string, request: AzureDeployRequest): Promise<AzureDeployResult[]> {
    const results: AzureDeployResult[] = []
    // One after another: Azure answers `RequestConflict` to a PUT while the previous one is still being made.
    for (const model of request.models) {
        try {
            await putDeployment(token, request.subscriptionId, request.resourceGroup, request.account, { name: model.model, format: model.format, model: model.model, version: model.version, sku: model.sku, capacity: model.capacity, ...(model.partner && request.provider ? { modelProviderData: request.provider } : {}) })
            results.push({ model: model.model, ok: true })
        } catch (err) {
            results.push({ model: model.model, ok: false, error: err instanceof ArmError ? err.message : String(err) })
        }
    }
    return results
}

export type AzureFinishRequest = { subscriptionId: string; resourceGroup: string; account: string; region: string; name: string; unavailable: string[] }

export type AzureFinish = { status: 'pending' } | { status: 'connected'; connection: BoxConnection }

function connectionConfigOf(deployments: ArmDeployment[], request: AzureFinishRequest): AzureConfig {
    return {
        deployments: Object.fromEntries(deployments.map(deployment => [deployment.name, { format: azureFormatOfModelFormat(deployment.format), model: deployment.model, ...(deployment.requestsPerMinute !== undefined ? { requestsPerMinute: deployment.requestsPerMinute } : {}), ...(deployment.tokensPerMinute !== undefined ? { tokensPerMinute: deployment.tokensPerMinute } : {}) }])),
        unavailable: request.unavailable.map(model => ({ model, reason: 'quota' as const })),
        resource: { subscriptionId: request.subscriptionId, resourceGroup: request.resourceGroup, account: request.account, region: request.region },
    }
}

// The states a deployment leaves on its own; `Canceled` or `Disabled` stay as they are.
const ON_ITS_WAY = new Set(['Accepted', 'Creating', 'Moving'])

// Once every chat deployment is made: the key, then the connection on the machine with what Azure said
// of each one. GPT-5.4 mini first, the model a connection runs when none is named. The address is the
// one Azure gives the resource, never one the browser sends: the machine sends the key there.
export async function azureFinish(workspaceId: number, token: string, request: AzureFinishRequest): Promise<AzureFinish> {
    const chat = (await listDeployments(token, request.subscriptionId, request.resourceGroup, request.account)).filter(deployment => isAzureChatModel(deployment.format, deployment.model))
    if (chat.some(deployment => ON_ITS_WAY.has(deployment.provisioningState))) return { status: 'pending' }
    const ready = chat.filter(deployment => deployment.provisioningState === 'Succeeded')
    if (!ready.length) throw new AppError('azureNoDeployment')
    const [key, account] = await Promise.all([listKeys(token, request.subscriptionId, request.resourceGroup, request.account), getAccount(token, request.subscriptionId, request.resourceGroup, request.account)])
    const models = ready.map(deployment => deployment.name).sort((a, b) => Number(b === AZURE_RECOMMENDED_MODEL) - Number(a === AZURE_RECOMMENDED_MODEL))
    const azure = connectionConfigOf(ready, request)
    const existing = (await listAiConnections(workspaceId)).connections.find(connection => connection.provider === 'azure' && !!connection.baseUrl && isSameAzureResource(connection.baseUrl, account.endpoint))
    if (existing) {
        // Signing in again on a resource already connected is how a model deployed since is added: the
        // connection takes the resource's deployments of today and its key of today, under its own name.
        await updateAiConnectionKeys(workspaceId, existing.id, { set: { AZURE_API_KEY: key } }, { signedIn: true })
        return { status: 'connected', connection: await updateAiConnection(workspaceId, existing.id, { models, azure }) }
    }
    const connection = await createAiConnection(workspaceId, { name: request.name, provider: 'azure', baseUrl: account.endpoint, models, extraModels: [], azure, keys: { AZURE_API_KEY: key } }, { signedIn: true })
    return { status: 'connected', connection }
}
