'use client'

import { memo, useEffect, useState } from 'react'
import { Badge } from '../../primitives/badge'
import { DEFAULT_SPAN, TILE_W, isoPosition, tileHeadLift } from '../iso'
import type { Tile } from '../types'
import { useKitTranslations } from '../../locale'
import { tileStatusLabel } from '../status-label'

const ENTER_MS = 200
const EXIT_MS = 140
// Top edge of the bubble, from the top of the tile.
export const STATUS_BUBBLE_TOP = -24

type Props = {
    // The hovered tile, null when the cursor is on nothing. A tile with no status (at rest) counts
    // as null: it has nothing to say.
    tile: Tile | null
    worldOffset: { left: number; top: number }
    reducedMotion?: boolean
}

// What a tile's colour says, on hover. Same anchoring as TileToastBubble, but the cursor keeps the
// pill alive, not a timer. The tone takes the block's tint: that pairing is what teaches the colour,
// not the word alone.
export const TileStatusBubble = memo(function TileStatusBubble({ tile, worldOffset, reducedMotion }: Props) {
    const t = useKitTranslations()
    const active = tile?.style.status ? tile : null
    // The tile actually painted. It outlives the cursor leaving for the length of the exit:
    // unmounting at once would make the pill vanish abruptly.
    const [rendered, setRendered] = useState<Tile | null>(active)

    useEffect(() => {
        if (active) {
            setRendered(active)
            return
        }
        if (!rendered) return
        const timer = setTimeout(() => setRendered(null), reducedMotion ? 0 : EXIT_MS)
        return () => clearTimeout(timer)
    }, [active, rendered, reducedMotion])

    const status = rendered?.style.status
    if (!rendered || !status) return null

    const exiting = active === null
    const span = rendered.span ?? DEFAULT_SPAN
    const AW = span * TILE_W
    const pos = isoPosition(rendered.position.col, rendered.position.row)

    return (
        <div
            className="absolute pointer-events-none"
            style={{
                left: pos.left + worldOffset.left - TILE_W / 2,
                top: pos.top + worldOffset.top - tileHeadLift(rendered.style, span),
                width: AW,
                zIndex: 99999,
            }}
        >
            {/* Centring element: translateX(-50%) is never animated, so the centring is stable. */}
            {/* Set against the north tip of the block, not above it: it is a label attached to the
                tile. It takes the place of the `hand`/`lock` badges, which TileBlock hides meanwhile:
                two signs for one state jostle each other. */}
            <div className="absolute left-1/2" style={{ top: STATUS_BUBBLE_TOP, transform: 'translateX(-50%)' }}>
                {/* The Badge's `soft` background is only a 12% tint, so transparent: on a coloured
                    block the word becomes unreadable. This layer is the opaque surface, the tone's
                    tint stays on top. */}
                {/* `key` on the id: sliding from one tile to its neighbour replays the entry, instead
                    of teleporting the pill without a word. */}
                <div
                    key={rendered.id}
                    className="inline-flex rounded-full bg-background/95"
                    style={{
                        animation: reducedMotion
                            ? undefined
                            : exiting
                              ? `iso-status-out ${EXIT_MS}ms ease-in forwards`
                              : `agent-toast-in ${ENTER_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                    }}
                >
                    {/* One size below the smallest Badge: the pill reads next to the 8px label on the
                        face, not at the scale of a panel pill. */}
                    <Badge tone={status.tone} size="xs" className="gap-0.5 px-1.5 py-px text-[8px]">
                        {tileStatusLabel(status, t)}
                    </Badge>
                </div>
            </div>
        </div>
    )
})
