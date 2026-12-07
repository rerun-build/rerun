'use client'

// Highlight of a tile: four walls of light standing on the four edges of its footprint, like four
// boards planted around it, the tile enclosed inside.
//
// Each wall is a rectangle of constant height, tilted by the same skewY as the faces of a block (the
// edge of an iso diamond rises or falls by half a height over half a width, i.e. atan(0.5) =
// 26.565°). The gradient stays vertical on screen after the skew, so each board fades from its own
// base without computing it per column.
//
// The walls render in TWO passes, which is the whole point: the two back boards stick out above the
// tile, the two front boards sit exactly where the tile is painted. In a single pass under the
// block, those two disappear and the box looks open at the front.

// Height of the boards, as a fraction of the diamond's depth on screen. Below 1 the box opens: the
// four boards no longer meet at the north tip and a background diamond shows in the middle.
const HEIGHT = 'var(--iso-halo-wall, 1.2)'
const PERIOD = 'var(--iso-halo-period, 2000ms)'
const SKEW = 26.565

export type HaloSide = 'back' | 'front'

// The four edges, named by the two tips they join, with the anchor of their board: `y` is the height
// of the starting tip on the diamond (0 = north tip, 0.5 = east/west, 1 = south tip), the board being
// pulled upward from that edge.
const WALLS = [
    { key: 'north-west', side: 'back', x: 0, y: 0.5, skew: -SKEW, tone: 1 },
    { key: 'north-east', side: 'back', x: 0.5, y: 0, skew: SKEW, tone: 0.85 },
    { key: 'south-west', side: 'front', x: 0, y: 0.5, skew: SKEW, tone: 0.9 },
    { key: 'south-east', side: 'front', x: 0.5, y: 1, skew: -SKEW, tone: 0.72 },
] as const satisfies readonly { key: string; side: HaloSide; x: number; y: number; skew: number; tone: number }[]

// The setting of each board is a single number, `intensity x tone`: the intensity comes from the
// board, the `tone` tells the four faces apart (the front ones fade out earlier, they cover the
// painted tile). It is written in two pieces because it reads two ways on either side of 1.
//
// Above 1, the foot is at full colour and the board stays full over `1 - 1/k` of its height before
// starting to fall. Below, there is no plateau and the foot itself is diluted. Either way the TWO
// ENDS never move: colour at floor level, exactly zero at the top of the board. The setting fills
// the wall, it neither lengthens nor shortens it, and only `--iso-halo-wall` decides its size.
const INTENSITY = 'var(--iso-halo-intensity, 0.5)'

const body = (color: string, tone: number) => {
    const sole = `color-mix(in srgb, ${color} min(100%, calc(100% * ${INTENSITY} * ${tone})), transparent)`
    const plateau = `max(0%, calc(100% - 100% / ${INTENSITY} / ${tone}))`
    return `linear-gradient(to top, ${sole} 0%, ${sole} ${plateau}, transparent 100%)`
}

export function TileHalo({ side, width, height, depth, offsetTop = 0, color, phase, reducedMotion }: { side: HaloSide; width: number; height: number; depth: number; offsetTop?: number; color: string; phase: number; reducedMotion?: boolean }) {
    // Phase shift as a fraction of the period: a row of lit tiles breathing on the same metronome
    // reads as a garland. Both passes share the same value, so the four boards of a tile breathe
    // together.
    const breathe = reducedMotion
        ? { opacity: 0.9 }
        : { animation: `iso-tile-halo ${PERIOD} ease-in-out infinite`, animationDelay: `calc(${PERIOD} * ${-phase.toFixed(3)})` }

    return (
        <div
            // Only the front boards blend, and the mode depends on the theme (`.iso-halo-front` in
            // styles.css). The block is a stacking context, the blend stops there.
            className={side === 'front' ? 'absolute inset-0 pointer-events-none iso-halo-front' : 'absolute inset-0 pointer-events-none'}
            style={offsetTop ? { top: offsetTop } : undefined}
        >
            <div className="absolute inset-0" style={breathe}>
                {WALLS.filter(wall => wall.side === side).map(wall => (
                    <div
                        key={wall.key}
                        className="absolute"
                        style={{
                            left: width * wall.x,
                            // The board is pulled from the edge of the TOP face, not the floor's,
                            // and extended downward by the block's thickness so it still lands on
                            // the floor. Taken from the floor, it would miss the top of the tile by
                            // that same thickness and leave an unlit diamond at the north tip, the
                            // box pierced in the middle.
                            top: `calc(${height * wall.y}px - ${height}px * ${HEIGHT})`,
                            width: width / 2,
                            height: `calc(${height}px * ${HEIGHT} + ${depth}px)`,
                            transform: `skewY(${wall.skew}deg)`,
                            transformOrigin: 'top left',
                            background: body(color, wall.tone),
                        }}
                    />
                ))}
            </div>
        </div>
    )
}
