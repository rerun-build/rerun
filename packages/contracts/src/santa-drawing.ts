// The holidays' dress of the mascots, as plain shapes: the web kit (`@rerun/ui/festive`) and the mobile
// app draw them each with their own SVG, from the same paths and colours.

// Where a hat sits: the ellipse its brim rests on, and how tall it stands above that ellipse's centre.
export type HatFit = { cx: number; cy: number; rx: number; ry: number; height: number }

export const SANTA_HAT_RED = { light: '#ff6b6b', mid: '#e0262b', dark: '#9b1014', flat: '#dc2626' } as const
export const SANTA_HAT_FUR = { light: '#ffffff', dark: '#dcdee8', top: '#e8e9f0', flat: '#f4f4f7' } as const

// The Chief of Staff's ball in Santa's red suit: from the hot spot on the upper left out to the far
// silhouette, the light the floor sends back, and the glow under it.
export const SANTA_SUIT = {
    stops: [
        [0, '#ffe1e1'],
        [0.2, '#ff8a8a'],
        [0.5, '#e0262b'],
        [0.8, '#9b1014'],
        [1, '#4c0507'],
    ] as [number, string][],
    bounce: '#ff8a8a',
    aura: '#e0262b',
}

export type SantaHatShape = {
    // The ellipse the fur band's top edge follows.
    top: number
    // The red cone, its tip flopped over to the back right.
    cone: string
    // The crease where the tip folds.
    fold: string
    // The front of the fur band around the brim.
    band: string
    pompom: { x: number; y: number; r: number }
}

export function santaHatShape({ cx, cy, rx: w, ry, height: h }: HatFit): SantaHatShape {
    const top = cy - h * 0.2
    const inner = 0.84
    const tip = { x: cx + 1.1 * w, y: cy - 0.55 * h }
    const cone = [
        `M${cx - inner * w} ${top}`,
        `C${cx - 0.86 * w} ${cy - 0.62 * h} ${cx - 0.42 * w} ${cy - h} ${cx + 0.12 * w} ${cy - h}`,
        `C${cx + 0.66 * w} ${cy - h} ${cx + 1.02 * w} ${cy - 0.82 * h} ${tip.x} ${tip.y}`,
        `C${cx + 0.92 * w} ${cy - 0.64 * h} ${cx + 0.64 * w} ${cy - 0.7 * h} ${cx + 0.52 * w} ${cy - 0.62 * h}`,
        `C${cx + 0.74 * w} ${cy - 0.46 * h} ${cx + 0.84 * w} ${cy - 0.3 * h} ${cx + inner * w} ${top}`,
        `A${inner * w} ${inner * ry} 0 0 1 ${cx - inner * w} ${top} Z`,
    ].join(' ')
    const fold = `M${tip.x} ${tip.y} C${cx + 0.92 * w} ${cy - 0.64 * h} ${cx + 0.64 * w} ${cy - 0.7 * h} ${cx + 0.52 * w} ${cy - 0.62 * h}`
    const band = `M${cx - w} ${top} L${cx - w} ${cy} A${w} ${ry} 0 0 0 ${cx + w} ${cy} L${cx + w} ${top} A${w} ${ry} 0 0 1 ${cx - w} ${top} Z`
    return { top, cone, fold, band, pompom: { x: tip.x, y: tip.y, r: w * 0.24 } }
}

export const SANTA_BEARD_COLORS = { white: '#ffffff', shadow: '#cfd2de' } as const

export type SantaBeardShape = { beard: string; moustache: string; strands: string[] }

// Drawn in the face's own plane, under the plate whose centre is (`cx`, `eyeY`): a full beard, a
// moustache, and the strands that give the beard its curls.
export function santaBeardShape(cx: number, eyeY: number): SantaBeardShape {
    const y = eyeY
    const beard = [
        `M${cx - 15} ${y + 5}`,
        `C${cx - 20} ${y + 15} ${cx - 16} ${y + 25} ${cx - 9} ${y + 28}`,
        `Q${cx - 6} ${y + 32} ${cx - 2} ${y + 30}`,
        `Q${cx} ${y + 32.5} ${cx + 2} ${y + 30}`,
        `Q${cx + 6} ${y + 32} ${cx + 9} ${y + 28}`,
        `C${cx + 16} ${y + 25} ${cx + 20} ${y + 15} ${cx + 15} ${y + 5}`,
        `C${cx + 9} ${y + 10} ${cx - 9} ${y + 10} ${cx - 15} ${y + 5} Z`,
    ].join(' ')
    const moustache = [
        `M${cx} ${y + 8.5}`,
        `C${cx - 3} ${y + 6.5} ${cx - 9} ${y + 7.5} ${cx - 11.5} ${y + 12}`,
        `C${cx - 7} ${y + 11} ${cx - 3} ${y + 12} ${cx} ${y + 10.5}`,
        `C${cx + 3} ${y + 12} ${cx + 7} ${y + 11} ${cx + 11.5} ${y + 12}`,
        `C${cx + 9} ${y + 7.5} ${cx + 3} ${y + 6.5} ${cx} ${y + 8.5} Z`,
    ].join(' ')
    const strands = [`M${cx - 10} ${y + 16} q2 3 0 6`, `M${cx + 10} ${y + 16} q-2 3 0 6`, `M${cx - 4} ${y + 21} q1.5 3 0 5.5`, `M${cx + 4} ${y + 21} q-1.5 3 0 5.5`]
    return { beard, moustache, strands }
}

// A hat on a buddy's block, whose top's centre is `top`: as wide as the top's inscribed ellipse, a
// little inside it; a taller block wears a shorter one so it stays inside the square the buddy is
// drawn in.
export function buddyHatFit({ top, halfW, halfH, depth }: { top: { x: number; y: number }; halfW: number; halfH: number; depth: number }): HatFit {
    return { cx: top.x, cy: top.y, rx: halfW * 0.65, ry: halfH * 0.65, height: depth > 20 ? 28 : 34 }
}
