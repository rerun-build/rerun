import { cn } from '../cn'

// Tight enough that the grid has melted away before the top and bottom of a short frame: a wider ellipse
// left a hard line along the top edge of the AI section.
const GRID_MASK = 'radial-gradient(ellipse 50% 50% at 50% 50%, black 35%, transparent 98%)'

// The graph paper under the beams, masked in an ellipse so the grid fades out before the edges. The rect
// overflows the viewBox widely: the pattern stays continuous whatever the framing. `id` is required, two
// grids on the same page cannot share a pattern.
export function BeamGrid({ id, viewW, viewH, grid = 40, className }: { id: string; viewW: number; viewH: number; grid?: number; className?: string }) {
    return (
        <svg
            viewBox={`0 0 ${viewW} ${viewH}`}
            fill="none"
            aria-hidden
            className={cn('pointer-events-none absolute inset-0 h-full w-full overflow-visible', className)}
            style={{
                maskImage: GRID_MASK,
                WebkitMaskImage: GRID_MASK,
            }}
        >
            <defs>
                <pattern id={id} x={grid / 2} y={0} width={grid} height={grid} patternUnits="userSpaceOnUse">
                    <path d={`M${grid} 0 H0 V${grid}`} fill="none" className="stroke-neutral-200 dark:stroke-neutral-800" strokeWidth={1} />
                </pattern>
            </defs>
            <rect x={-viewW} y={-viewH} width={viewW * 3} height={viewH * 3} fill={`url(#${id})`} />
        </svg>
    )
}
