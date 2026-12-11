import type { CSSProperties, ReactNode, Ref } from 'react'
import { cn } from '../cn'

// Where a branch's lines stand, as CSS lengths. `x`: the trunk, from the start edge. `top`: where the
// trunk starts, above the branch when negative. `bend`: where it bends off, from the top of the branch.
// `radius`: the bend's. `reach`: how far the bend goes toward the content. `gap`: how far past the
// bottom the trunk runs, to meet the next branch across the space between them.
export type TreeBranchGeometry = { x: string; top: string; bend: string; radius: string; reach: string; gap: string }

const DEFAULT_GEOMETRY: TreeBranchGeometry = { x: '0px', top: '0px', bend: '1.35rem', radius: '0.5rem', reach: '1rem', gap: '0px' }

// One branch of a tree: a trunk down the start edge and a rounded bend toward its content. The trunk
// runs to the bend (to the bottom for every branch but the last) and the bend only draws the curve, so
// no segment is drawn twice: the lines are translucent, and a doubled one reads brighter.
export function TreeBranch({ as = 'div', ref, last = false, geometry, lineClassName, className, children }: { as?: 'div' | 'li'; ref?: Ref<HTMLDivElement>; last?: boolean; geometry?: Partial<TreeBranchGeometry>; lineClassName?: string; className?: string; children: ReactNode }) {
    const { x, top, bend, radius, reach, gap } = { ...DEFAULT_GEOMETRY, ...geometry }
    const style = { '--branch-x': x, '--branch-top': top, '--branch-bend': bend, '--branch-radius': radius, '--branch-reach': reach, '--branch-gap': gap } as CSSProperties
    const content = (
        <>
            <span aria-hidden className={cn('absolute start-[var(--branch-x)] top-[var(--branch-top)] border-s', last ? 'h-[calc(var(--branch-bend)-var(--branch-top))]' : 'bottom-[calc(var(--branch-gap)*-1)]', lineClassName)} />
            <span aria-hidden className={cn('absolute start-[var(--branch-x)] top-[var(--branch-bend)] h-[var(--branch-radius)] w-[var(--branch-reach)] rounded-es-[var(--branch-radius)] border-s border-b', lineClassName)} />
            {children}
        </>
    )
    return as === 'li' ? (
        <li className={cn('relative', className)} style={style}>
            {content}
        </li>
    ) : (
        <div ref={ref} className={cn('relative', className)} style={style}>
            {content}
        </div>
    )
}
