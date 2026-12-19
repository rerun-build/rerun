import { bestEffort } from '@rerun/contracts'
import * as SecureStore from 'expo-secure-store'

import { KEYCHAIN } from '@/auth/secure-storage'
import type { Point } from '@/components/buddy/geometry'

// The finger that finished scratching lifts on the link: that lift is not a copy.
const INERT_AFTER_REVEAL_MS = 500

export const justRevealed = (revealedAt: number) => Date.now() - revealedAt < INERT_AFTER_REVEAL_MS

export const SCRATCH_BRUSH = 40
// Past this share of the surface cleared, the rest of the layer goes on its own.
export const SCRATCH_REVEAL_AT = 0.45
const GRID = 12

function distanceToSegment(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = dx * dx + dy * dy
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

// The share of the surface the finger's strokes cleared, read on a grid.
export function scratchedShare(strokes: Point[][], width: number, height: number, brush = SCRATCH_BRUSH): number {
    if (width <= 0 || height <= 0) return 0
    const reach = brush / 2
    let cells = 0
    let cleared = 0
    for (let y = GRID / 2; y < height; y += GRID) {
        for (let x = GRID / 2; x < width; x += GRID) {
            cells++
            const point = { x, y }
            if (strokes.some(stroke => stroke.some((a, index) => distanceToSegment(point, a, stroke[Math.min(index + 1, stroke.length - 1)]) <= reach))) cleared++
        }
    }
    return cells ? cleared / cells : 0
}

export function strokePath(stroke: Point[]): string {
    if (stroke.length === 0) return ''
    const [first, ...rest] = stroke
    // A single touch still clears a dot.
    const tail = rest.length ? rest : [{ x: first.x + 0.1, y: first.y }]
    return `M${first.x} ${first.y}${tail.map(point => `L${point.x} ${point.y}`).join('')}`
}

// Scratched once on this phone, the link shows straight away the next time.
const scratchedKey = (userId: string, workspaceId: number) => `rerun.referralScratchedAt.${userId}.${workspaceId}`

export async function readReferralScratchedAt(userId: string, workspaceId: number): Promise<string | null> {
    return SecureStore.getItemAsync(scratchedKey(userId, workspaceId)).catch(() => null)
}

export function saveReferralScratchedAt(userId: string, workspaceId: number): void {
    bestEffort(SecureStore.setItemAsync(scratchedKey(userId, workspaceId), new Date().toISOString(), KEYCHAIN), 'mobile.referral.scratched')
}
