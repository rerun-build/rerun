// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StepRow } from './StepRow'
import { ToolImageThumb } from './ToolImage'

vi.mock('@/components/chat/AttachmentLightbox', () => ({ AttachmentLightbox: ({ paths }: { paths: string[] }) => createElement('div', { 'data-testid': 'lightbox' }, paths.join(',')) }))

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    root = null
    container = null
})

const ICON = { icon: () => createElement('svg', { 'data-testid': 'tool-icon' }) }
const FALLBACK = createElement('span', { 'data-testid': 'fallback' })

async function show(thumbProps: Partial<Parameters<typeof ToolImageThumb>[0]>) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const thumb = createElement(ToolImageThumb, { path: 'reports/board.png', fallback: FALLBACK, ...thumbProps })
    const step = createElement(StepRow, { iconProps: ICON, label: 'Analyze Image', detail: 'reports/board.png', status: 'done', thumb }, createElement('p', { 'data-testid': 'details' }, 'input'))
    await act(async () => root!.render(step))
    const q = (id: string) => container!.querySelector(`[data-testid="${id}"]`)
    return { q, image: () => container!.querySelector('img'), line: () => container!.querySelector<HTMLButtonElement>('button[aria-expanded]')! }
}

describe('ToolImageThumb on a step', () => {
    it('shows the picture in place of the tool icon, read from the Box', async () => {
        const { q, image } = await show({ agentId: 'agent-1' })
        expect(image()?.getAttribute('src')).toContain('/api/files/raw?agentId=agent-1&path=reports%2Fboard.png')
        expect(q('tool-icon')).toBeNull()
        expect(q('fallback')).toBeNull()
    })

    it('reads the picture where the conversation keeps its files, for the Chief of Staff', async () => {
        const { image } = await show({ rawUrlFor: path => `/foreman/${path}` })
        expect(image()?.getAttribute('src')).toBe('/foreman/reports/board.png')
    })

    it('opens full screen on a click, without opening the step', async () => {
        const { q } = await show({ agentId: 'agent-1' })
        const thumb = container!.querySelector<HTMLButtonElement>('button[title="board.png"]')!
        await act(async () => thumb.click())
        expect(q('lightbox')?.textContent).toBe('reports/board.png')
        expect(q('details')).toBeNull()
    })

    it('opens the step on a click of the line', async () => {
        const { q, line } = await show({ agentId: 'agent-1' })
        await act(async () => line().click())
        expect(q('details')).not.toBeNull()
        expect(q('lightbox')).toBeNull()
        expect(line().getAttribute('aria-expanded')).toBe('true')
    })

    it('gives the icon back when the picture fails to load', async () => {
        const { q, image } = await show({ agentId: 'agent-1' })
        await act(async () => image()!.dispatchEvent(new Event('error')))
        expect(image()).toBeNull()
        expect(q('fallback')).not.toBeNull()
    })

    it('keeps the icon when nothing can serve the file', async () => {
        const { q, image } = await show({})
        expect(image()).toBeNull()
        expect(q('fallback')).not.toBeNull()
    })
})
