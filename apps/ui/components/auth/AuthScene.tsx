'use client'

import { useResolvedIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { AuthStageBoard } from './AuthStageBoard'

// The full-frame backdrop of the auth surfaces: the iso grid fills the whole background, a central veil
// hollows out the form's place. The edge fade is left to the grid's own `mask`: a second opaque
// gradient on top would eat the clusters before they reach the edge.
//
// The gradient is set on the element that carries it: var(--background) resolves where it is declared,
// so writing it on an ancestor would freeze the value and break light mode. A radial-gradient's radii
// are measured on the full width and height, not on the half-dimensions: 25%/38% covers the form column
// and nothing more.
const centerScrim =
    'radial-gradient(ellipse 30% 44% at 50% 50%, var(--background) 56%, color-mix(in oklab, var(--background) 55%, transparent) 82%, transparent 100%)'

// The backdrop is a background, and it was too noticeable: a full-frame veil makes it recede behind the
// form, without touching the status colours, which stay right, only duller. The useful ceiling is ~80%:
// beyond it the board fades out, the Boxes lose their name and only a texture remains. The veil is
// painted in var(--background) and not black, otherwise in light mode it would dirty the page instead
// of erasing it.
const veil = 'color-mix(in oklab, var(--background) 50%, transparent)'

// The dialog is much narrower than the page, and the grid framing is measured on its container: as is,
// it would squeeze the four clusters into unreadable tiles. So it is framed on a stage wider than the
// dialog, centred, of which the dialog shows only the middle: the clusters are cropped by the edges
// instead of shrunk. The central veil stays measured on the stage, so it covers the form column as on
// the page.
const DIALOG_STAGE_WIDTH = '64rem'

export function AuthScene({ variant = 'page' }: { variant?: 'page' | 'dialog' }) {
    // The scene is hidden under sm (and the dialog becomes a vaul bottom sheet there): no animated grid
    // is mounted just to hide it in CSS.
    const isMobile = useResolvedIsMobile()
    if (isMobile !== false) return null

    return (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={{ width: variant === 'dialog' ? DIALOG_STAGE_WIDTH : '100%' }}>
                <AuthStageBoard />
                <div className="absolute inset-0" style={{ background: veil }} />
                <div className="absolute inset-0" style={{ backgroundImage: centerScrim }} />
            </div>
        </div>
    )
}
