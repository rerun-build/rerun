// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { mountsInboxSurface, render } from './InboxSurface.harness'

mountsInboxSurface()

const recap = { id: 'cos-1', title: 'Your week', items: [] }
const labelled = () => document.querySelector('[aria-label^="Notifications"]')?.getAttribute('aria-label') ?? ''

describe.each(['pill', 'row'] as const)('the %s count', trigger => {
    it('counts the Chief of Staff’s card as one more thing waiting', () => {
        render({ trigger, open: false })
        const alone = labelled()
        render({ trigger, open: false, recap })
        expect(labelled()).not.toBe(alone)
        expect(labelled()).toMatch(/2/)
    })
})
