// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tile } from '@rerun/ui/iso-grid'
// Not exported by the kit: IsoGrid draws it over the hovered tile when its host gives `renderTileHover`.
import { TileHover } from '../../../../packages/ui/src/iso-grid/components/TileHoverCard'
import { tileFromAgent } from './iso-adapter'
import type { IsoAgent } from './types'

const agent = (id: string, col: number): IsoAgent => ({ id, name: id, handle: id, description: null, templateId: null, status: 'idle', position: { col, row: 2 }, workspaceId: 1, spaceId: 's1', disabledAt: null, disabledReason: null })
const scout = tileFromAgent(agent('scout', 2), false, 0, 'live', null, null)
const iris = tileFromAgent(agent('iris', 6), false, 0, 'live', null, null)
const TILES = [scout, iris]
const render = (tileId: string) => (tileId === 'iris' || tileId === 'scout' ? createElement('p', { 'data-card': tileId }, `card of ${tileId}`) : null)

let container: HTMLDivElement
let root: Root

async function hover(tile: Tile | null, draw: (tileId: string) => ReturnType<typeof render> = render) {
    await act(async () => root.render(createElement(TileHover, { tile, tiles: TILES, selectedTileId: null, worldOffset: { left: 0, top: 0 }, reducedMotion: true, render: draw })))
}
const advance = async (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
const card = () => document.querySelector<HTMLElement>('[data-card]')

beforeEach(() => {
    vi.useFakeTimers()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
})

describe('TileHover', () => {
    it('opens after the pointer rested on a tile a moment, never on a pass', async () => {
        await hover(scout)
        await advance(300)
        expect(card()).toBeNull()
        await hover(null)
        await advance(500)
        expect(card()).toBeNull()
        await hover(scout)
        await advance(400)
        expect(card()?.dataset.card).toBe('scout')
    })

    it('moves to a neighbour at once and closes shortly after the pointer left', async () => {
        await hover(scout)
        await advance(400)
        await hover(iris)
        await advance(0)
        expect(card()?.dataset.card).toBe('iris')
        await hover(null)
        await advance(100)
        expect(card()?.dataset.card).toBe('iris')
        await advance(100)
        expect(card()).toBeNull()
    })

    it('closes on Escape and stays closed until the pointer leaves the tile', async () => {
        await hover(scout)
        await advance(400)
        await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
        expect(card()).toBeNull()
        await hover(scout)
        await advance(1000)
        expect(card()).toBeNull()
        await hover(null)
        await advance(200)
        await hover(scout)
        await advance(400)
        expect(card()?.dataset.card).toBe('scout')
    })

    it('shows nothing for a tile with nothing to say', async () => {
        await hover(scout, () => null)
        await advance(400)
        expect(card()).toBeNull()
    })
})
