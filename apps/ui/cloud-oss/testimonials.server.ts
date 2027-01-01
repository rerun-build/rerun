// A self-hosted install quotes no sign-up count, no review and no score.
export async function readUserCount(): Promise<number> {
    return 0
}

export async function readTrustpilotRating(): Promise<{ score: number; count: number } | null> {
    return null
}

type ReviewSource = 'appsumo' | 'trustpilot'
type PublicReview = { id: string; source: ReviewSource; url: string; author: string; role: string; avatar: string | null; buddy?: string; quote: string }

export type SiteScore = { source: ReviewSource; name: string; url: string; score: number; stars: number; count: number }
export type CheckoutProof = { reviews: readonly PublicReview[]; sites: SiteScore[] }

export async function readCheckoutProof(): Promise<CheckoutProof> {
    return { reviews: [], sites: [] }
}
