import { MotionGlobalConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'

// A screen of the organization console mounted alone, and how its tests read and click it.

let container: HTMLDivElement
let root: Root

export function mountsConsoleView(): void {
    beforeEach(() => {
        ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
        // happy-dom rejects the animation of an element that leaves.
        MotionGlobalConfig.skipAnimations = true
        container = document.createElement('div')
        document.body.appendChild(container)
        root = createRoot(container)
    })

    afterEach(() => {
        act(() => root.unmount())
        document.body.innerHTML = ''
        vi.useRealTimers()
    })
}

export const render = (node: ReactNode) => act(async () => root.render(<TooltipProvider>{node}</TooltipProvider>))
export const text = () => document.body.textContent ?? ''
export const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]
const labelledBy = (candidate: HTMLElement) => document.getElementById(candidate.getAttribute('aria-labelledby') ?? '')?.textContent?.trim()
export const button = (name: string) => buttons().find(candidate => candidate.textContent?.trim() === name || candidate.getAttribute('aria-label') === name || labelledBy(candidate) === name)
