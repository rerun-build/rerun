'use client'

import { memo, useMemo } from 'react'
import { TILE_H, TILE_W, containerFaceCenter, isoPosition, tileZ } from '../iso'
import type { Container, ContainerSide } from '../types'

// Transparent clickable area of a cell: it extends past the mark, nobody aims at a 20px glyph.
const HIT_W = TILE_W
const HIT_H = TILE_H

// Everything below is expressed in cells and projected by `isoPosition`: a shape described in this
// frame lies in the ground plane, with no CSS transform. A rotateX would only squash vertically,
// without giving the two bars of the "+" their own foreshortening.
//
// Corners are rounded in the same frame: a radius in cells, a quadratic whose corner is the control
// point. The projection being affine, the projected rounding is exactly the ground's, whereas a
// `stroke-linejoin: round` would round in the screen plane.
function floorPath(corners: [number, number][], radius: number) {
    const cut = (from: [number, number], to: [number, number]): [number, number] => {
        const dx = to[0] - from[0]
        const dy = to[1] - from[1]
        const len = Math.hypot(dx, dy)
        // Never more than half an edge, otherwise two neighbouring corners would overlap.
        const k = Math.min(radius, len / 2) / len
        return [from[0] + dx * k, from[1] + dy * k]
    }
    const at = ([u, v]: [number, number]) => {
        const p = isoPosition(u, v)
        return `${p.left.toFixed(2)},${p.top.toFixed(2)}`
    }

    const n = corners.length
    let d = ''
    for (let i = 0; i < n; i++) {
        const cur = corners[i]
        const enter = cut(cur, corners[(i - 1 + n) % n])
        const exit = cut(cur, corners[(i + 1) % n])
        d += `${i === 0 ? 'M' : 'L'} ${at(enter)} Q ${at(cur)} ${at(exit)} `
    }

    const points = corners.map(([u, v]) => isoPosition(u, v))
    return {
        d: `${d}Z`,
        halfW: Math.max(...points.map(p => Math.abs(p.left))),
        halfH: Math.max(...points.map(p => Math.abs(p.top))),
    }
}

// Circle also described in the ground frame: the projection being affine, its four cubics become
// exactly the ellipse of the lying circle, with no hand-computed rx/ry.
const CIRCLE_KAPPA = 0.5522847498307936

function floorCircle(radius: number) {
    const k = radius * CIRCLE_KAPPA
    const at = (u: number, v: number) => {
        const p = isoPosition(u, v)
        return `${p.left.toFixed(2)},${p.top.toFixed(2)}`
    }

    const d =
        `M ${at(radius, 0)} ` +
        `C ${at(radius, k)} ${at(k, radius)} ${at(0, radius)} ` +
        `C ${at(-k, radius)} ${at(-radius, k)} ${at(-radius, 0)} ` +
        `C ${at(-radius, -k)} ${at(-k, -radius)} ${at(0, -radius)} ` +
        `C ${at(k, -radius)} ${at(radius, -k)} ${at(radius, 0)} Z`

    // The extremes of the ellipse fall on the ground diagonals.
    const diag = radius * Math.SQRT1_2
    return { d, halfW: isoPosition(diag, -diag).left, halfH: isoPosition(diag, diag).top }
}

// "+" aligned on the grid axes, like everything lying in the scene. The radius exceeds half the bar
// thickness, so their ends come out fully rounded.
const PLUS_ARM = 0.17
const PLUS_THICKNESS = 0.024
const PLUS_RADIUS = 0.021

// The plate: a disc of the ground, so an ellipse on screen, carrying the background and border. Its
// radius is not a magic number, it is the arm of the "+" plus its padding.
const PLATE_PADDING = 0.105

const MARK = (() => {
    const plate = floorCircle(PLUS_ARM + PLATE_PADDING)

    const a = PLUS_ARM
    const t = PLUS_THICKNESS
    const plus = floorPath(
        [
            [-t, -a],
            [t, -a],
            [t, -t],
            [a, -t],
            [a, t],
            [t, t],
            [t, a],
            [-t, a],
            [-t, t],
            [-a, t],
            [-a, -t],
            [-t, -t],
        ],
        PLUS_RADIUS
    )

    // Margin for the border, otherwise the viewBox clips it.
    const pad = 2
    return { plate: plate.d, plus: plus.d, width: 2 * plate.halfW + pad, height: 2 * plate.halfH + pad }
})()

// Gap between the container face and the centre of the mark, in cells: the mark sits in the very
// first free cell, almost against the face. The half puts the axis perpendicular to the face
// exactly on a cell centre.
const FACE_GAP = 0.5

// Anchor of the mark for each face: the middle of the edge, pushed FACE_GAP cells outwards. The mark
// stays on the exact axis of the face, even if a grid line passes under it: that axis is what the
// neighbouring Box takes as its centre, and the two only read as aligned if they share the same
// middle.
function anchorForSide(container: Container, side: ContainerSide) {
    const face = containerFaceCenter(container, side)

    switch (side) {
        case 'top-right':
            return { col: face.col, row: face.row - FACE_GAP }
        case 'bottom-right':
            return { col: face.col + FACE_GAP, row: face.row }
        case 'bottom-left':
            return { col: face.col, row: face.row + FACE_GAP }
        case 'top-left':
            return { col: face.col - FACE_GAP, row: face.row }
    }
}

type ContainerAddHandlesProps = {
    container: Container
    // The faces that accept a neighbour. The host owns the placement rule: a face with no room
    // carries no mark at all.
    sides: readonly ContainerSide[]
    worldOffset: { left: number; top: number }
    label: string
    activeSide: ContainerSide | null
    // The component passes the container id back so the host keeps stable callbacks shared by all
    // containers.
    onAdd: (containerId: string, side: ContainerSide) => void
    onSideHover: (containerId: string, side: ContainerSide | null) => void
}

export const ContainerAddHandles = memo(function ContainerAddHandles({ container, sides, worldOffset, label, activeSide, onAdd, onSideHover }: ContainerAddHandlesProps) {
    const spots = useMemo(
        () =>
            sides.map(side => {
                const anchor = anchorForSide(container, side)
                const p = isoPosition(anchor.col, anchor.row)
                return {
                    side,
                    // isoPosition returns the north corner of the cell: the click area is recentred on it.
                    left: p.left + worldOffset.left + TILE_W / 2 - HIT_W / 2,
                    top: p.top + worldOffset.top - HIT_H / 2,
                    // The mark is a ground decal: it is depth-sorted like a one-cell block, otherwise it
                    // paints over the relief of neighbouring tiles. A tile is drawn `blockHeight` px
                    // above the ground, so its silhouette bites into the next cell: to the north-west,
                    // that is the mark's.
                    z: tileZ(anchor.col, anchor.row),
                }
            }),
        [container, sides, worldOffset]
    )

    return (
        <>
            {spots.map(({ side, left, top, z }, i) => (
                <button
                    key={side}
                    type="button"
                    aria-label={label}
                    title={label}
                    className="iso-add-mark absolute flex cursor-pointer items-center justify-center focus-visible:outline-none"
                    data-active={activeSide === side ? '' : undefined}
                    style={{ left, top, width: HIT_W, height: HIT_H, zIndex: z, animationDelay: `${i * 35}ms`, pointerEvents: 'auto' }}
                    // The IsoGrid root hit-test would start a pan under the "+": it sits outside the
                    // container, so on empty space.
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => {
                        e.stopPropagation()
                        onAdd(container.id, side)
                    }}
                    onPointerEnter={() => onSideHover(container.id, side)}
                    onPointerLeave={() => onSideHover(container.id, null)}
                    onFocus={() => onSideHover(container.id, side)}
                    onBlur={() => onSideHover(container.id, null)}
                >
                    <svg className="iso-add-mark-glyph" width={MARK.width} height={MARK.height} viewBox={`${-MARK.width / 2} ${-MARK.height / 2} ${MARK.width} ${MARK.height}`} aria-hidden>
                        <path className="iso-add-mark-plate" d={MARK.plate} />
                        <path className="iso-add-mark-plus" d={MARK.plus} />
                    </svg>
                </button>
            ))}
        </>
    )
})
