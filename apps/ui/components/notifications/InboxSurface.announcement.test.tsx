// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { InboxAnnouncement } from '@rerun/ui/inbox'

import { mountsInboxSurface, render } from './InboxSurface.harness'

mountsInboxSurface()

const announcement: InboxAnnouncement = {
    key: 'n-1',
    item: { id: 's1', agentId: 'a1', agentName: 'Gmail', status: 'error', title: '', message: 'Gmail stopped working.', updatedAt: null },
    bundled: 1,
    loud: true,
}

const row = () => document.querySelector<HTMLButtonElement>('button[aria-controls]')!

describe('the Needs you row of the inbox', () => {
    it('stretches under its own line to show an arrival', () => {
        render({ trigger: 'row', open: false, announcement })
        expect(row().textContent).toContain('Needs you')
        expect(row().textContent).toContain('Gmail stopped working.')
    })

    it('opens the arrival on a click', () => {
        const onAnnouncementClick = vi.fn()
        const onOpenChange = vi.fn()
        render({ trigger: 'row', open: false, announcement, onAnnouncementClick, onOpenChange })
        act(() => row().click())
        expect(onAnnouncementClick).toHaveBeenCalledOnce()
        expect(onOpenChange).not.toHaveBeenCalled()
    })

    it('opens the list on a click when nothing arrives', () => {
        const onOpenChange = vi.fn()
        render({ trigger: 'row', open: false, announcement: null, onOpenChange })
        expect(row().textContent).not.toContain('Gmail stopped working.')
        act(() => row().click())
        expect(onOpenChange).toHaveBeenCalledWith(true)
    })

    it('holds the arrival while the focus is on it', () => {
        const onAnnouncementHoldChange = vi.fn()
        render({ trigger: 'row', open: false, announcement, onAnnouncementHoldChange })
        act(() => row().focus())
        expect(onAnnouncementHoldChange).toHaveBeenLastCalledWith(true)
    })
})
