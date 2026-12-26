// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BuddyAct } from '@rerun/ui/iso-grid'

vi.mock('motion/react', async () => (await import('@/test/motion-mock')).motionMock())

const { ChatFace } = await import('./ChatFace')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

function played(face: BuddyAct) {
    act(() => root.render(createElement(ChatFace, { agentId: 'agent-1', act: face })))
    return container.querySelector('.buddy-stage')?.getAttribute('data-buddy-act')
}

describe('the coworker of a chat line', () => {
    it('goes back to rest when its run stops, without cheering', () => {
        expect(played('thinking')).toBe('thinking')
        expect(played('rest')).toBe('rest')
    })

    it('cheers when its thread says the run ended on an answer', () => {
        played('searching')
        expect(played('done')).toBe('done')
    })
})
