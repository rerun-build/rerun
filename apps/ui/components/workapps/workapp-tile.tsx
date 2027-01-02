import type { GridPosition, Tile } from '@rerun/ui/iso-grid'
import { renderToStaticMarkup } from 'react-dom/server'

import { WORKAPP_GLYPHS, workappColor } from './WorkappIcon'
import type { Workapp } from './types'

const WORKAPP_TILE_DEPTH = 7

// The tile's logo is an image: the glyph is drawn once as an SVG of its own, in the white the icon wears.
function glyphUrl(workapp: Workapp): string {
    const Glyph = WORKAPP_GLYPHS[workapp.icon]
    const drawn = renderToStaticMarkup(<Glyph />).replaceAll('currentColor', '#ffffff')
    const svg = drawn.includes('xmlns=') ? drawn : drawn.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

/** A Workapp on the board: a low slab in its colour with its glyph lying on it, beside the coworkers that run it. */
export function tileFromWorkapp(workapp: Workapp, position: GridPosition, containerId?: string): Tile {
    return {
        id: `workapp:${workapp.slug}`,
        position,
        span: 2,
        containerId,
        style: { color: workappColor(workapp), depth: WORKAPP_TILE_DEPTH, image: glyphUrl(workapp), status: { label: workapp.name, tone: 'neutral' } },
        ariaLabel: workapp.name,
    }
}
