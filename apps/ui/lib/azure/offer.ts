import type { ArmCatalogModel, ArmDeployment, AzureUsage } from '@/lib/azure/arm'

// The models Rerun offers to deploy on a Foundry resource, read off the region's catalogue and the
// subscription's quota there. Measured on a new pay-as-you-go subscription (17/12/2026): GPT-5.4 mini has
// quota in the EU Data Zone, GPT-5.5 and later, GPT-6.x and every Claude have none until Microsoft
// grants some; Grok, DeepSeek, Kimi, Mistral and MAI have a little.

// The publishers whose chat models run in Rerun's loop: OpenAI's over Responses, Anthropic's over
// Messages, the others over chat completions.
const PUBLISHERS = ['OpenAI', 'Anthropic', 'xAI', 'DeepSeek', 'MoonshotAI', 'Mistral AI', 'Microsoft'] as const

// How many of each publisher's newest models are offered: the catalogue keeps every past version.
const PER_PUBLISHER: Record<string, number> = { OpenAI: 8, Anthropic: 4 }
const OTHERS_PER_PUBLISHER = 2

// What the catalogue lists beside the chat models, which no coworker talks to.
const NOT_A_CHAT_MODEL = /audio|realtime|transcri|tts|image|embed|rerank|ocr|document|parse|codex|decision|router|search|nano|-code|code-|flux|whisper/i

// GPT-5.4 mini: the one OpenAI model a new subscription can deploy, in the EU Data Zone.
export const AZURE_RECOMMENDED_MODEL = 'gpt-5.4-mini'

// A deployment takes the subscription's quota for its model in this region; more than this is never asked.
const MAX_CAPACITY = 1000

type AzureSku = 'DataZoneStandard' | 'GlobalStandard'

export type AzureOfferModel = {
    model: string
    format: string
    version: string
    sku: AzureSku
    capacity: number
    // The subscription has quota for it here.
    available: boolean
    // Global: Azure may run it in any region, outside the Data Zone of the resource.
    anyRegion: boolean
    // Anthropic asks who deploys it (`modelProviderData`).
    partner: boolean
    // A deployment of it is already on the resource.
    deployed: boolean
}

const releaseOf = (name: string) => name.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? []

function newestFirst(a: string, b: string): number {
    const [x, y] = [releaseOf(a), releaseOf(b)]
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const diff = (y[i] ?? 0) - (x[i] ?? 0)
        if (diff) return diff
    }
    return a.localeCompare(b)
}

// A model a coworker can talk to, from its publisher and its name: the catalogue's, and a deployment
// already on a resource (embeddings, Whisper, images and the like stay out of the connection).
export function isAzureChatModel(format: string, name: string): boolean {
    if (!(PUBLISHERS as readonly string[]).includes(format) || NOT_A_CHAT_MODEL.test(name)) return false
    return format !== 'Microsoft' || /^MAI-/i.test(name)
}

function isChatModel(model: ArmCatalogModel): boolean {
    if (model.capabilities?.chatCompletion !== 'true' || !isAzureChatModel(model.format, model.name)) return false
    if (/deprecat|retir/i.test(model.lifecycleStatus ?? '')) return false
    // Partners billed through the Marketplace other than Anthropic are left out (decided 17/12/2026).
    return model.format === 'Anthropic' || !model.isMarketplaceRequired
}

// One version per model: Azure's default, and for Claude the one Azure hosts itself rather than
// Anthropic, whose prompts never leave Azure.
function pickVersion(versions: ArmCatalogModel[]): ArmCatalogModel {
    const hostedByAzure = versions.find(version => version.capabilities?.hostedOn === 'azure')
    return hostedByAzure ?? versions.find(version => version.isDefaultVersion) ?? versions[0]!
}

function skuOf(model: ArmCatalogModel): { sku: AzureSku; usageName?: string; maximum?: number } | null {
    const skus = model.skus ?? []
    const dataZone = model.format === 'Anthropic' ? undefined : skus.find(sku => sku.name === 'DataZoneStandard')
    const chosen = dataZone ?? skus.find(sku => sku.name === 'GlobalStandard')
    return chosen ? { sku: chosen.name as AzureSku, usageName: chosen.usageName, maximum: chosen.capacity?.maximum } : null
}

export function azureOffer(catalog: ArmCatalogModel[], usages: AzureUsage[], deployments: ArmDeployment[] = []): AzureOfferModel[] {
    const quota = new Map(usages.map(usage => [usage.name, Math.max(0, usage.limit - usage.current)]))
    const deployed = new Set(deployments.map(deployment => deployment.model))
    const byModel = new Map<string, ArmCatalogModel[]>()
    for (const model of catalog.filter(isChatModel)) byModel.set(`${model.format}\n${model.name}`, [...(byModel.get(`${model.format}\n${model.name}`) ?? []), model])

    const offer: AzureOfferModel[] = []
    for (const publisher of PUBLISHERS) {
        const names = [...byModel.keys()].filter(key => key.startsWith(`${publisher}\n`)).map(key => key.split('\n')[1]!)
        for (const name of names.sort(newestFirst).slice(0, PER_PUBLISHER[publisher] ?? OTHERS_PER_PUBLISHER)) {
            const model = pickVersion(byModel.get(`${publisher}\n${name}`)!)
            const sku = skuOf(model)
            if (!sku) continue
            const free = sku.usageName ? (quota.get(sku.usageName) ?? 0) : 0
            const capacity = Math.min(free, sku.maximum ?? MAX_CAPACITY, MAX_CAPACITY)
            offer.push({ model: name, format: model.format, version: model.version, sku: sku.sku, capacity, available: capacity > 0, anyRegion: sku.sku === 'GlobalStandard', partner: model.format === 'Anthropic', deployed: deployed.has(name) })
        }
    }
    return offer.sort((a, b) => Number(b.model === AZURE_RECOMMENDED_MODEL) - Number(a.model === AZURE_RECOMMENDED_MODEL) || Number(b.available || b.deployed) - Number(a.available || a.deployed))
}
