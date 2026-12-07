import { MARK_PATH } from '@rerun/ui/logo'
import { prefersReducedMotion } from '@rerun/ui/motion'
import type { Options, Shape } from 'canvas-confetti'

const DURATION_MS = 2500
const EMIT_INTERVAL_MS = 60
const EMITTERS_PER_TICK = 3
const PARTICLES_PER_EMITTER = 2
const NEUTRALS = ['#ffffff', '#e5e5e5', '#a3a3a3']

let buddyShape: Shape | null = null
let firing = false

// canvas-confetti assigns the color by particle index (`colors[i % colors.length]`), so a shot of 2
// particles would only ever see the first 2 shades of the palette.
function rotated(colors: string[]) {
    const offset = Math.floor(Math.random() * colors.length)
    return [...colors.slice(offset), ...colors.slice(0, offset)]
}

function confettiColors() {
    const style = getComputedStyle(document.documentElement)
    return [...NEUTRALS, ...['--brand', '--brand-tint'].map(name => style.getPropertyValue(name).trim())]
}

export async function fireRerunConfetti() {
    if (firing) return
    if (prefersReducedMotion()) return
    firing = true

    // `shapeFromPath` is typed as a named export (namespace merge) but the ESM build of canvas-confetti
    // only exposes it on the default export: destructuring it breaks at runtime.
    const { default: confetti } = await import('canvas-confetti')

    buddyShape ??= confetti.shapeFromPath({ path: MARK_PATH })

    const baseOptions: Options = {
        shapes: [buddyShape],
        particleCount: PARTICLES_PER_EMITTER,
        angle: 270,
        spread: 55,
        startVelocity: 10,
        gravity: 2.2,
        ticks: 300,
        scalar: 3,
    }

    const colors = confettiColors()
    const start = performance.now()
    let lastEmit = -Infinity

    const emit = (now: number) => {
        const elapsed = now - start
        if (elapsed > DURATION_MS) {
            firing = false
            return
        }
        if (elapsed - lastEmit >= EMIT_INTERVAL_MS) {
            lastEmit = elapsed
            // Origins stratified over the width: a random x shared by all particles of a shot would make them
            // fall in clumps, with gaps between them.
            for (let slot = 0; slot < EMITTERS_PER_TICK; slot++) {
                void confetti({
                    ...baseOptions,
                    colors: rotated(colors),
                    origin: { x: (slot + Math.random()) / EMITTERS_PER_TICK, y: -0.15 },
                    drift: (Math.random() - 0.5) * 1.5,
                })
            }
        }
        requestAnimationFrame(emit)
    }

    requestAnimationFrame(emit)
}
