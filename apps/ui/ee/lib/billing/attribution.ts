import { prefixedAttribution, toAttribution } from '@rerun/analytics'
import { isRecord } from '@rerun/contracts'
import type { Json } from '@/app/api/database.types'

// How the workspace's owner reached Rerun, from `workspaces.attribution`, spread into the metadata of
// its subscription so a paying customer keeps a source in Stripe. Only the keys that hold something:
// Stripe takes 50 per object, and an empty one reads as a source nobody can resolve.
export function attributionMetadata(attribution: Json | null | undefined): Record<string, string> {
    if (!isRecord(attribution)) return {}
    return { ...prefixedAttribution('first_', toAttribution(attribution.first)), ...prefixedAttribution('last_', toAttribution(attribution.last)) }
}
