// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { messageActionItems } from '@/components/chat/message-actions/message-action-items'
import { SelectableMessage } from '@/components/chat/message-actions/SelectableMessage'
import { stubPictureClipboard } from '@/test/picture-clipboard'

import { AttachmentLightbox } from './AttachmentLightbox'

// happy-dom's Web Animations reject on cancel, which motion does on every retarget.
for (const proto of [Element.prototype, HTMLElement.prototype]) Reflect.deleteProperty(proto, 'animate')

let root: Root

function Conversation({ path }: { path: string }) {
    const [open, setOpen] = useState(true)
    return (
        <SelectableMessage messageId="m1" isUser selected={false} items={messageActionItems({ isUser: true })} onSelect={() => {}} onAction={() => {}}>
            <p>Here is the pump.</p>
            {open && <AttachmentLightbox paths={[path]} names={[path]} index={0} rawUrlFor={file => `/raw/${file}`} onIndexChange={() => {}} onClose={() => setOpen(false)} />}
        </SelectableMessage>
    )
}

const show = (path: string) => act(async () => root.render(<Conversation path={path} />))
// The dialog listens for a press outside it from the next tick only.
const nextTick = () => act(async () => void (await new Promise(resolve => setTimeout(resolve))))

const copyButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="Copy image"]')

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.body.appendChild(document.createElement('div')))
})

afterEach(() => {
    act(() => root.unmount())
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('a picture of a message opened large', () => {
    it.each([
        ['the picture', '[role="dialog"] img'],
        ['what is around it', '[data-slot="dialog-overlay"]'],
    ])('leaves a right click on %s to the browser, not to the menu of the message', async (_case, target) => {
        await show('pump.png')
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        await act(async () => void document.querySelector(target)!.dispatchEvent(event))
        expect(document.querySelector('[role="menu"]')).toBeNull()
        expect(event.defaultPrevented).toBe(false)
    })

    it('leaves a long press to the browser too', async () => {
        await show('pump.png')
        vi.useFakeTimers()
        await act(async () => {
            document.querySelector('[role="dialog"] img')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }))
            await vi.advanceTimersByTimeAsync(1_000)
        })
        expect(document.querySelector('[role="menu"]')).toBeNull()
    })

    it('closes on a press around it, and gives the message its menu back', async () => {
        await show('pump.png')
        await nextTick()
        await act(async () => void document.querySelector('[data-slot="dialog-overlay"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
        expect(document.querySelector('[role="dialog"]')).toBeNull()
        await act(async () => void document.querySelector('[data-message-id] p')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
        expect(document.querySelector('[role="menu"]')).not.toBeNull()
    })

    it('copies the picture from its button', async () => {
        const clipboard = stubPictureClipboard()
        await show('pump.jpg')
        await act(async () => copyButton()!.click())
        expect(await clipboard.pictures()).toEqual([{ type: 'image/png', src: '/raw/pump.jpg' }])
        expect(document.querySelector('button[aria-label="Image copied"]')).not.toBeNull()
    })

    it('says so when the picture cannot be copied', async () => {
        stubPictureClipboard({ readable: false })
        const error = vi.spyOn(toast, 'error')
        await show('pump.jpg')
        await act(async () => copyButton()!.click())
        expect(error).toHaveBeenCalledTimes(1)
        expect(copyButton()).not.toBeNull()
    })

    it.each(['plan.pdf', 'demo.mp4'])('has no such button on %s', async path => {
        await show(path)
        expect(document.querySelector('a[download]')).not.toBeNull()
        expect(copyButton()).toBeNull()
    })
})
