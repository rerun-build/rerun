import { cn } from '../cn'
import type { FloorLight } from './Floor'

// The Orb's own colours, split the way its light would be: the indigo-violet of its body carries
// far, the pink-lilac of its rim only reaches a short way before it melts into the rest.
const BODY = '104, 80, 252'
const RIM = '192, 124, 255'
// Light catching an edge goes nearly white: only a breath of the Orb's lilac is left in it.
const EDGE = '226, 216, 255'

const DITHER = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`

// The light only falls: whole along its axis, it eases out to nothing at `spread` degrees either
// side of it, so its upper bound climbs back to the Orb instead of cutting across. The axis is
// straight down, swung by --light-angle toward wherever the pointer is; the further it swings the
// narrower it gets, like a spot being aimed, so its upper edge never rises past the horizon.
export function fall(spread: number, at = '50% 0%') {
    const edge = `min(${spread}deg, calc(88deg - var(--light-tilt, 0deg)))`
    return `conic-gradient(from calc(180deg - var(--light-angle, 0deg)) at ${at}, #000 0deg, #000 calc(${edge} * 0.6), transparent ${edge}, transparent calc(360deg - ${edge}), #000 calc(360deg - ${edge} * 0.6), #000 360deg)`
}

// The floor of the New coworker room shows across it and fades before the dialog's edges.
export const ROOM_FADE = 'radial-gradient(ellipse 820px 520px at 50% calc(50% + 240px), #000 0%, rgba(0,0,0,0.6) 50%, transparent 100%)'

// The light of what stands in the room (the Orb, or the coworker in its place) falls on the floor
// too: the same cone from the same moving source, swung the same way, with a little brighter lines
// where it lands.
export function roomFloorLight(focused: boolean): FloorLight {
    const source = 'calc(50% + var(--orb-x, 0px)) calc(50% + var(--orb-y, 0px))'
    return {
        masks: [fall(focused ? 60 : 80, source), `radial-gradient(760px 440px at ${source}, #000, rgba(0,0,0,0.55) 35%, rgba(0,0,0,0.18) 70%, transparent)`],
        light: 'rgb(104 80 252 / 0.2)',
        dark: 'rgb(200 190 255 / 0.18)',
    }
}

// And it thins out with the distance to the Orb, gently first then for good, so it never draws a
// rim of its own.
function reach(width: number, height: number) {
    return `radial-gradient(${width}px ${height}px at 50% 0%, #000, rgba(0, 0, 0, 0.66) 30%, rgba(0, 0, 0, 0.28) 60%, rgba(0, 0, 0, 0.08) 82%, transparent)`
}

type Sheet = { color: string; alpha: number; spread: number; width: number; height: number }

function LightSheet({ sheet, grain = false }: { sheet: Sheet; grain?: boolean }) {
    return (
        <div className="absolute inset-0" style={{ maskImage: fall(sheet.spread) }}>
            <div className="absolute inset-0" style={{ maskImage: reach(sheet.width, sheet.height) }}>
                <div className="absolute inset-0" style={{ backgroundColor: `rgba(${sheet.color}, ${sheet.alpha})` }} />
                {grain && <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: DITHER }} />}
            </div>
        </div>
    )
}

// The one light of the dialog, with its apex on the Orb's centre, behind the creature. The Orb sits
// too close to the field for a narrow cone to cover it, so the light is a wide, soft fall that
// reaches the field's corners, with a stronger core running from the Orb to the middle of the field.
// It is drawn over the field so it carries on across the card's edge instead of stopping behind it:
// screened on the dark theme, where it lightens, multiplied on the light one, where coloured light
// on a white page can only tint it. `focused` is the Orb thinking over a typed job: the light
// gathers onto the field.
export function OrbLight({ focused, top, className }: { focused: boolean; top: number; className?: string }) {
    return (
        <>
            <Fall focused={focused} top={top} tone="light" className={cn('mix-blend-multiply dark:hidden', className)} />
            <Fall focused={focused} top={top} tone="dark" className={cn('hidden mix-blend-screen dark:block', className)} />
        </>
    )
}

function Fall({ focused, top, tone, className }: { focused: boolean; top: number; tone: 'light' | 'dark'; className?: string }) {
    const k = tone === 'dark' ? 1 : 0.62
    const spill: Sheet = focused ? { color: BODY, alpha: 0.09 * k, spread: 72, width: 620, height: 340 } : { color: BODY, alpha: 0.1 * k, spread: 84, width: 760, height: 330 }
    const core: Sheet = focused ? { color: BODY, alpha: 0.12 * k, spread: 30, width: 460, height: 360 } : { color: BODY, alpha: 0.09 * k, spread: 40, width: 460, height: 330 }
    const rim: Sheet = { color: RIM, alpha: 0.08 * k, spread: 60, width: 280, height: 170 }
    return (
        <div aria-hidden className={cn('pointer-events-none absolute left-1/2 h-[560px] w-[1280px]', className)} style={{ top, transform: 'translate(calc(-50% + var(--orb-x, 0px)), var(--orb-y, 0px))' }}>
            <LightSheet sheet={spill} grain={tone === 'dark'} />
            <LightSheet sheet={core} />
            <LightSheet sheet={rim} />
        </div>
    )
}

// Where that light lands: the card faces it, so its surface gives back a little more than the air
// around it, and its top edge catches it. Both narrow with the light when the Orb is thinking, and
// slide along the card by --light-dx as the light swings.
export function FieldLight({ focused }: { focused: boolean }) {
    return (
        <>
            <span aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit]" style={{ background: `radial-gradient(${focused ? '50% 110%' : '62% 120%'} at calc(50% + var(--light-dx, 0px)) 0%, rgba(${BODY}, ${focused ? 0.075 : 0.06}), transparent 80%)` }} />
            <span aria-hidden className="pointer-events-none absolute -top-px hidden h-px -translate-x-1/2 dark:block" style={{ left: 'calc(50% + var(--light-dx, 0px))', width: focused ? '50%' : '64%', background: `linear-gradient(90deg, transparent, rgba(${EDGE}, ${focused ? 0.26 : 0.2}), transparent)` }} />
            <span aria-hidden className="pointer-events-none absolute -top-px h-px -translate-x-1/2 dark:hidden" style={{ left: 'calc(50% + var(--light-dx, 0px))', width: focused ? '50%' : '64%', background: `linear-gradient(90deg, transparent, rgba(${BODY}, ${focused ? 0.34 : 0.26}), transparent)` }} />
        </>
    )
}
