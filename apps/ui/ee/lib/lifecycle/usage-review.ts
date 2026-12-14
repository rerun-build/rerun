// The one thing the quarterly review puts forward, chosen by how the workspace is used: storage once
// its disk is past this share, else the paid app it has no slot of. Nothing when nothing fits.
export const USAGE_REVIEW_DISK_SHARE = 0.7

export type UsageHighlightKind = 'storage' | 'linkedin' | 'whatsapp'

export type UsageFacts = {
    // Used over total disk, null when the machine's disk is not known.
    diskShare: number | null
    storageOffered: boolean
    appsOffered: boolean
    linkedinSlots: number
    whatsappSlots: number
}

export function usageHighlightOf(facts: UsageFacts): UsageHighlightKind | null {
    if (facts.storageOffered && facts.diskShare !== null && facts.diskShare > USAGE_REVIEW_DISK_SHARE) return 'storage'
    if (!facts.appsOffered) return null
    if (facts.linkedinSlots === 0) return 'linkedin'
    if (facts.whatsappSlots === 0) return 'whatsapp'
    return null
}
