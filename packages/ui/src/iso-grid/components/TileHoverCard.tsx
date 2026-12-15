'use client'

import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react'

import { HoverCard, HoverCardContent, HoverCardTrigger } from '../../primitives/hover-card'
import { spanOf, tileBox } from '../board-geometry'
import type { Tile } from '../types'
import { TileResultsCard, tileHeadTop } from './TileResultsCard'
import { TileStatusBubble } from './TileStatusBubble'

const OPEN_MS = 400
const CLOSE_MS = 150
const CARD_GAP = 8

type Props = {
    // The tile under the pointer, null on the floor or during a drag.
    tile: Tile | null
    tiles: readonly Tile[]
    selectedTileId: string | null
    worldOffset: { left: number; top: number }
    render: (tileId: string) => ReactNode
}

type HoverProps = Omit<Props, 'render'> & { reducedMotion: boolean; render?: (tileId: string) => ReactNode }

/**
 * What the hovered tile says: the host's card when it gives one, else the pill of its colour and the card
 * of its unseen results. Both are always mounted, because they hold their own exit: unmounting them when
 * the pointer leaves would cut it short.
 */
export function TileHover({ render, reducedMotion, ...props }: HoverProps) {
    if (render) return <TileHoverCard {...props} render={render} />
    return (
        <>
            <TileStatusBubble tile={props.tile} worldOffset={props.worldOffset} reducedMotion={reducedMotion} />
            <TileResultsCard tile={props.tile} selected={!!props.tile && props.tile.id === props.selectedTileId} worldOffset={props.worldOffset} reducedMotion={reducedMotion} />
        </>
    )
}

// The board reads every pointer event for its own hover, pan and drag: the card's must stay its own.
const keep = (event: SyntheticEvent) => event.stopPropagation()

/** A card above the tile the pointer rests on: it opens after a moment, moves at once to a neighbour, and stays while the pointer is on it. */
function TileHoverCard({ tile, tiles, selectedTileId, worldOffset, render }: Props) {
    const [shownId, setShownId] = useState<string | null>(null)
    const [overCard, setOverCard] = useState(false)
    // Closed with Escape: it stays closed until the pointer leaves that tile.
    const [dismissedId, setDismissedId] = useState<string | null>(null)
    const hoveredId = tile?.id ?? null
    const pointed = hoveredId === dismissedId ? null : hoveredId
    const target = overCard ? shownId : pointed

    useEffect(() => {
        if (dismissedId && hoveredId !== dismissedId) setDismissedId(null)
    }, [hoveredId, dismissedId])

    useEffect(() => {
        if (target === shownId) return
        const delay = target ? (shownId ? 0 : OPEN_MS) : CLOSE_MS
        const timer = setTimeout(() => setShownId(target), delay)
        return () => clearTimeout(timer)
    }, [target, shownId])

    useEffect(() => {
        if (!shownId) setOverCard(false)
    }, [shownId])

    const shown = shownId ? tiles.find(candidate => candidate.id === shownId) : undefined
    const content = shown ? render(shown.id) : null
    if (!shown || !content) return null

    // The whole block, from the pill over its head to its footprint: above it or, near the top of the
    // board, under it, the card never covers the coworker it speaks of.
    const box = tileBox(shown.position.col, shown.position.row, spanOf(shown), worldOffset)
    const headTop = tileHeadTop(shown, shown.id === selectedTileId)
    return (
        <HoverCard open>
            <HoverCardTrigger asChild>
                <span aria-hidden className="pointer-events-none absolute" style={{ left: box.left, top: box.top + headTop, width: box.width, height: box.height - headTop }} />
            </HoverCardTrigger>
            <HoverCardContent
                side="top"
                align="center"
                sideOffset={CARD_GAP}
                collisionPadding={12}
                className="w-auto p-0"
                onPointerEnter={() => setOverCard(true)}
                onPointerLeave={() => setOverCard(false)}
                onPointerDown={keep}
                onPointerMove={keep}
                onPointerUp={keep}
                onWheel={keep}
                onContextMenu={keep}
                onEscapeKeyDown={() => {
                    setDismissedId(shown.id)
                    setOverCard(false)
                    setShownId(null)
                }}
            >
                {content}
            </HoverCardContent>
        </HoverCard>
    )
}
