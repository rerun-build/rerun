import { MICROS_PER_CREDIT, reportBestEffortFailure } from '@rerun/contracts'
import { chargeManagedCall, checkManagedCredit, managedPriceMultiplier } from '@rerun/cloud/billing.server'
import { creditSoldServiceSlugs, getManagedProvider } from '@/lib/managed/registry'
import type { ManagedCharge, ManagedProvider, ManagedToolDef } from '@/lib/managed/types'
import { managedTarget, type ServiceManifest } from '@/lib/services/manifest'
import type { VaultUsagePrice } from '@/lib/vault/types'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

// What a managed app Rerun pays per call costs the workspace: checked before the call, taken off its
// Rerun credit after. A self-hosted install prices nothing (`managedPriceMultiplier` is null there).

const REFUSALS = {
    exhausted: 'Not run: the Rerun credit of this workspace is used up. Tell the user to top it up in Settings › Billing, then run the same call again.',
    paused: 'Not run: a member paused the Rerun credit of this workspace. Tell the user to resume it in Settings › Billing, then run the same call again.',
    closed: 'Not run: this app is not available in this workspace. Do not call it again; carry on with the other tools you have.',
} as const

// The apps a workspace is not offered because its organization closed the credit they are paid with.
export async function closedCreditApps(workspaceId: number): Promise<string[]> {
    return (await workspaceFeaturesOf(workspaceId)).credits ? [] : creditSoldServiceSlugs()
}

// "1.9 credits", "<0.1 credit": the model reads a figure precise enough to weigh a post against a read.
function creditsLabel(micros: number): string {
    const credits = micros / MICROS_PER_CREDIT
    if (credits > 0 && credits < 0.1) return '<0.1 credit'
    const figure = credits >= 10 ? String(Math.round(credits)) : String(Math.round(credits * 10) / 10)
    return `${figure} ${figure === '1' ? 'credit' : 'credits'}`
}

function atMultiplier(costMicros: number, multiplier: number): number {
    return Math.round(costMicros * multiplier)
}

/** What a call costing Rerun `costMicros` takes off the credit, in credits. Null where nothing is sold. */
export function managedCredits(costMicros: number): number | null {
    const multiplier = managedPriceMultiplier()
    return multiplier === null ? null : atMultiplier(costMicros, multiplier) / MICROS_PER_CREDIT
}

// Every tool of a priced provider says what it costs, so the coworker weighs it before calling. Where the
// credit is closed the call is refused, and its price would only have the coworker speak of credits.
export async function pricedToolDefs(provider: ManagedProvider, defs: ManagedToolDef[], workspaceId: number): Promise<ManagedToolDef[]> {
    const multiplier = managedPriceMultiplier()
    const { pricing } = provider
    if (!pricing || multiplier === null || !(await workspaceFeaturesOf(workspaceId)).credits) return defs
    return defs.map(def => {
        const note = pricing.priceNote(def.name, cost => creditsLabel(atMultiplier(cost, multiplier)))
        return note ? { ...def, description: `${def.description} ${note}` } : def
    })
}

// The price the catalog shows next to the app, already at the credit's margin. Null when nothing is sold.
function managedHeadlinePrice(provider: ManagedProvider): { operation: string; billedMicros: number } | null {
    const multiplier = managedPriceMultiplier()
    if (!provider.pricing || multiplier === null) return null
    const { operation, costMicros } = provider.pricing.headline
    return { operation, billedMicros: atMultiplier(costMicros, multiplier) }
}

// The price of an app Rerun pays per call, from the provider of its managed sign-in. None where nothing is sold.
export function catalogUsagePrice(manifest: ServiceManifest): VaultUsagePrice | null {
    const provider = manifest.authMethods.map(method => managedTarget(method)?.provider).find(Boolean)
    const managed = provider ? getManagedProvider(provider) : undefined
    const headline = managed ? managedHeadlinePrice(managed) : null
    return headline?.operation === 'post' ? { operation: 'post', billedMicros: headline.billedMicros } : null
}

// The text the coworker reads instead of running the call, or null when the credit covers it.
export async function managedCallRefusal(provider: ManagedProvider, workspaceId: number, tool: string, args: Record<string, unknown>): Promise<string | null> {
    const estimate = provider.pricing?.estimate(tool, args)
    if (!estimate) return null
    const verdict = await checkManagedCredit(workspaceId, estimate.costMicros)
    return verdict === 'ok' ? null : REFUSALS[verdict]
}

// A call that ran is answered whatever happens to its debit: the debit that did not land is logged.
export async function chargeManagedResult(provider: ManagedProvider, workspaceId: number, engineAgentId: string | null, tool: string, args: Record<string, unknown>, result: unknown): Promise<void> {
    const charge: ManagedCharge | null | undefined = provider.pricing?.actual(tool, args, result)
    if (!charge || charge.costMicros <= 0) return
    try {
        await chargeManagedCall({ workspaceId, engineAgentId, provider: provider.id, operation: charge.operation, costMicros: charge.costMicros })
    } catch (err) {
        reportBestEffortFailure(err, 'managed call not billed', { provider: provider.id, tool, workspaceId, costMicros: charge.costMicros })
    }
}
