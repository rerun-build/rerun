// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FLOATING_LAYER_ID } from '@/components/browser/floating-layer'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'
import { useForemanStore } from '@/stores/foreman.store'
import { stubPictureClipboard } from '@/test/picture-clipboard'

import { useOpenFileWindow } from './FileWindowContext'
import { FileWindowHost } from './FileWindowHost'

const drawn = vi.hoisted(() => vi.fn())
vi.mock('@/components/files/FilePreview', () => ({
    FilePreview: ({ fileName, content, rawUrl }: { fileName: string; content: string | null; rawUrl: string }) => {
        drawn()
        return createElement('p', { 'data-preview': fileName, 'data-url': rawUrl }, content)
    },
}))

// happy-dom's Web Animations reject on cancel, which motion does on every retarget.
for (const proto of [Element.prototype, HTMLElement.prototype]) Reflect.deleteProperty(proto, 'animate')

let root: Root
let text: string

function Tile({ name }: { name: string }) {
    const open = useOpenFileWindow()
    const written = text
    return (
        <button type="button" data-tile={name} onClick={event => open?.({ file: { path: name, name, rawUrl: `/raw?path=${name}`, read: async () => ({ content: written, truncated: false }) }, from: event.currentTarget })}>
            {name}
        </button>
    )
}

const App = () => (
    <TooltipProvider>
        <FileWindowHost>
            <Tile name="plan.md" />
            <Tile name="orders.csv" />
            <Tile name="invoice.pdf" />
            <Tile name="pump.png" />
        </FileWindowHost>
        <div id={FLOATING_LAYER_ID} />
    </TooltipProvider>
)

const draw = () => act(async () => root.render(<App />))
const openFile = (name: string) =>
    act(async () => {
        const tile = document.querySelector<HTMLButtonElement>(`[data-tile="${name}"]`)!
        tile.focus()
        tile.click()
    })
const press = (label: string) => act(async () => document.querySelector<HTMLButtonElement>(`#${FLOATING_LAYER_ID} button[aria-label="${label}"]`)!.click())
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map(tab => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`)
const frame = () => document.querySelector<HTMLElement>('[data-floating-window] > section')
const gone = () => vi.waitFor(() => expect(frame()).toBeNull())

beforeEach(async () => {
    text = 'first'
    useBrowserWindowsStore.setState({ windows: [], hosted: { files: null, terminals: null }, topZ: 0 })
    const container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    await draw()
})

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    act(() => root.unmount())
    document.body.innerHTML = ''
})

describe('the window of the files', () => {
    it('opens each file on its own tab of one window, once', async () => {
        await openFile('plan.md')
        await openFile('orders.csv')
        expect(tabs()).toEqual(['plan.md', 'orders.csv*'])
        await openFile('plan.md')
        expect(tabs()).toEqual(['plan.md*', 'orders.csv'])
        expect(document.querySelectorAll('[data-floating-window]')).toHaveLength(1)
    })

    it('reads again a file opened again, which its coworker may have rewritten', async () => {
        await openFile('plan.md')
        expect(document.querySelector('[data-preview]')?.textContent).toBe('first')
        text = 'second'
        await draw()
        await openFile('plan.md')
        expect(document.querySelector('[data-preview]')?.textContent).toBe('second')
    })

    it('draws a PDF from a new URL each time it is opened, even once the window was closed', async () => {
        const clock = vi.spyOn(Date, 'now')
        const shownAt = async (now: number) => {
            clock.mockReturnValue(now)
            await openFile('invoice.pdf')
            expect(document.querySelector('a[download]')?.getAttribute('href')).toBe('/raw?path=invoice.pdf')
            return document.querySelector('[data-preview]')?.getAttribute('data-url')
        }
        expect(await shownAt(1_000)).toBe('/raw?path=invoice.pdf&opened=1000')
        expect(await shownAt(2_000)).toBe('/raw?path=invoice.pdf&opened=2000')
        clock.mockRestore()
        await press('Close')
        await gone()
        vi.spyOn(Date, 'now').mockReturnValue(3_000)
        await openFile('invoice.pdf')
        expect(document.querySelector('[data-preview]')?.getAttribute('data-url')).toBe('/raw?path=invoice.pdf&opened=3000')
    })

    it('copies the picture it shows, and offers it on a picture only', async () => {
        const clipboard = stubPictureClipboard()
        await openFile('invoice.pdf')
        expect(document.querySelector('button[aria-label="Copy image"]')).toBeNull()
        await openFile('pump.png')
        const shown = document.querySelector('[data-preview]')?.getAttribute('data-url')
        await press('Copy image')
        expect(await clipboard.pictures()).toEqual([{ type: 'image/png', src: shown }])
        expect(document.querySelector('button[aria-label="Image copied"]')).not.toBeNull()
    })

    it('puts away the tooltip of the copy button once pressed from the keyboard', async () => {
        stubPictureClipboard()
        await openFile('pump.png')
        await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Copy image"]')!.focus())
        expect(document.querySelector('[role="tooltip"]')).not.toBeNull()
        await press('Copy image')
        expect(document.querySelector('[role="tooltip"]')).toBeNull()
    })

    it('moves without drawing its file again', async () => {
        HTMLElement.prototype.setPointerCapture = () => {}
        await openFile('orders.csv')
        const before = frame()!.style.translate
        const bar = frame()!.firstElementChild!
        const drag = (type: string, clientX: number) => act(async () => void bar.dispatchEvent(new PointerEvent(type, { clientX, clientY: 0, pointerId: 1, bubbles: true })))
        drawn.mockClear()
        await drag('pointerdown', 0)
        await drag('pointermove', -60)
        await drag('pointermove', -120)
        await drag('pointerup', -120)
        expect(frame()!.style.translate).not.toBe(before)
        expect(drawn).not.toHaveBeenCalled()
    })

    it('closes one tab and shows the one beside it', async () => {
        await openFile('plan.md')
        await openFile('orders.csv')
        await press('Close orders.csv')
        await vi.waitFor(() => expect(tabs()).toEqual(['plan.md*']))
        expect(document.activeElement).toBe(frame())
    })

    it('brings the whole tab into view, its close button included', async () => {
        const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
        await openFile('plan.md')
        await openFile('orders.csv')
        const tab = scrolled.mock.contexts.at(-1) as HTMLElement
        expect(tab.querySelector('button[aria-label="Close orders.csv"]')).not.toBeNull()
    })

    it('closes on Escape as soon as it opened, keeps the key to itself and gives the focus back', async () => {
        await openFile('plan.md')
        expect(document.activeElement).toBe(frame())
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        await act(async () => void document.activeElement!.dispatchEvent(escape))
        expect(escape.defaultPrevented).toBe(true)
        expect(document.activeElement?.getAttribute('data-tile')).toBe('plan.md')
        expect(useBrowserWindowsStore.getState().hosted.files).toBeNull()
        await gone()
    })

    it('folds into a pill that counts the other files, and unfolds when a file is opened', async () => {
        await openFile('plan.md')
        await openFile('orders.csv')
        await press('Minimize')
        expect(tabs()).toEqual([])
        expect(frame()?.textContent).toContain('orders.csv+1')
        await openFile('plan.md')
        expect(tabs()).toEqual(['plan.md*', 'orders.csv'])
    })

    it('leaves nothing of an account once another one signs in', async () => {
        await openFile('plan.md')
        await act(async () => useForemanStore.getState().reset())
        await gone()
    })
})
