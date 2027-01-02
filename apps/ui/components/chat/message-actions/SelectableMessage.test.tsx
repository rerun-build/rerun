// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AttachmentTile } from '@/components/chat/AttachmentTile'
import { MediaAlbum } from '@/components/chat/MediaAlbum'
import { ToolImageThumb } from '@/components/chat/ToolImage'
import { stubPictureClipboard } from '@/test/picture-clipboard'

import { messageActionItems } from './message-action-items'
import { SelectableMessage } from './SelectableMessage'

const rawUrlFor = (path: string) => `/raw/${path}`
const open = () => {}
const album = (...names: string[]) => <MediaAlbum items={names.map(name => ({ path: name, name, src: rawUrlFor(name) }))} captions onOpen={open} />

let root: Root
const onAction = vi.fn()

function show(children: ReactNode) {
    act(() =>
        root.render(
            <SelectableMessage messageId="m1" isUser={false} selected={false} items={messageActionItems({ isUser: false })} onSelect={open} onAction={onAction}>
                <p>Here are the two tries.</p>
                {children}
            </SelectableMessage>
        )
    )
}

const rightClick = (selector: string) => act(async () => void document.querySelector(selector)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const labels = () => rows().map(row => row.textContent)
const choose = (label: string) => act(async () => rows().find(row => row.textContent?.startsWith(label))!.click())

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onAction.mockReset()
    root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('the menu of a right click on a picture of a message', () => {
    it.each([
        ['a lone picture', album('pump.png'), 'pump.png'],
        ['a picture of an album', album('pump.png', 'valve.jpg'), 'pump.png'],
        ['a picture among other files', <AttachmentTile key="tile" path="pump.webp" rawUrlFor={rawUrlFor} onOpen={open} />, 'pump.webp'],
        ['a lone tile', <AttachmentTile key="tile" path="pump.webp" rawUrlFor={rawUrlFor} onOpen={open} standalone />, 'pump.webp'],
        ['the picture a step looked at', <ToolImageThumb key="thumb" path="pump.png" rawUrlFor={rawUrlFor} fallback={null} />, 'pump.png'],
    ])('copies %s, not the text', async (_case, children, name) => {
        const clipboard = stubPictureClipboard()
        const success = vi.spyOn(toast, 'success')
        show(children)
        await rightClick('button img')
        expect(labels()[0]).toBe('Copy image')
        await choose('Copy image')
        expect(await clipboard.pictures()).toEqual([{ type: 'image/png', src: `/raw/${name}` }])
        expect(clipboard.writeText).not.toHaveBeenCalled()
        expect(onAction).not.toHaveBeenCalled()
        expect(success).toHaveBeenCalledWith('Image copied')
    })

    it('says so when the picture cannot be copied', async () => {
        stubPictureClipboard({ readable: false })
        const error = vi.spyOn(toast, 'error')
        const success = vi.spyOn(toast, 'success')
        show(album('pump.png'))
        await rightClick('button img')
        await choose('Copy image')
        expect(error).toHaveBeenCalledTimes(1)
        expect(success).not.toHaveBeenCalled()
    })

    it('still copies the text of the message with Copy', async () => {
        show(album('pump.png'))
        await rightClick('button img')
        await choose('CopyC')
        expect(onAction).toHaveBeenCalledWith('copy', undefined)
    })

    it.each([
        ['the text', album('pump.png'), 'p'],
        ['a video', album('demo.mp4'), 'button'],
        ['a document', <AttachmentTile key="tile" path="plan.pdf" rawUrlFor={rawUrlFor} onOpen={open} />, 'button'],
    ])('offers no picture on %s', async (_case, children, target) => {
        show(children)
        await rightClick(target)
        expect(labels()).toContain('CopyC')
        expect(labels()).not.toContain('Copy image')
    })
})
