// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubClipboard } from '@/ee/test/clipboard'
import { button, buttons, click, container, reasonOf, render } from '@/ee/test/console-dom'

import { AgentSetupCard, type AgentSetupConnection } from './AgentSetup'

// The copied tick animates; happy-dom cancels each animation with an AbortError.
MotionGlobalConfig.skipAnimations = true

describe('AgentSetupCard', () => {
    afterEach(() => vi.unstubAllGlobals())

    const connection = (overrides: Partial<AgentSetupConnection> = {}): AgentSetupConnection => ({
        brandName: 'Nordlys',
        mcpUrl: 'https://app.test/api/mcp/organization',
        restUrl: 'https://app.test/api/v1',
        serverName: 'nordlys',
        onCreateKey: vi.fn(async () => ({ ok: true as const, key: 'rko_fresh' })),
        ...overrides,
    })

    it('creates the key on the first copy only, and copies the prompt that carries it', async () => {
        const copied = stubClipboard()
        const setup = connection()
        await render(<AgentSetupCard connection={setup} />)
        expect(container.textContent).toContain('Let your agent set it up')
        await click(button('Copy prompt'))
        await click(button('Copied'))
        expect(setup.onCreateKey).toHaveBeenCalledOnce()
        expect(copied).toHaveLength(2)
        expect(copied[0]).toContain('Nordlys')
        expect(copied[0]).toContain('https://app.test/api/mcp/organization')
        expect(copied[0]).toContain('Authorization: Bearer rko_fresh')
        expect(copied[0]).toContain('codex mcp add')
    })

    it('shows the prompt with the key hidden until it exists', async () => {
        await render(<AgentSetupCard connection={connection()} />)
        await click(button('Show prompt'))
        expect(container.textContent).toContain('rko_••••••••')
        expect(container.textContent).not.toContain('rko_fresh')
    })

    it('copies the prompt with its key from the shown prompt too, never the hidden one', async () => {
        const copied = stubClipboard()
        const setup = connection()
        await render(<AgentSetupCard connection={setup} />)
        await click(button('Show prompt'))
        await click(buttons().findLast(each => each.getAttribute('aria-label') === 'Copy prompt')!)
        expect(setup.onCreateKey).toHaveBeenCalledOnce()
        expect(copied[0]).toContain('Authorization: Bearer rko_fresh')
        expect(copied[0]).not.toContain('•')
    })

    it('creates one key when the button is pressed twice before it re-renders', async () => {
        stubClipboard()
        const setup = connection()
        await render(<AgentSetupCard connection={setup} />)
        const copyButton = button('Copy prompt')
        await act(async () => {
            copyButton.click()
            copyButton.click()
        })
        expect(setup.onCreateKey).toHaveBeenCalledOnce()
    })

    it('says why the key was refused', async () => {
        const copied = stubClipboard()
        await render(<AgentSetupCard connection={connection({ onCreateKey: async () => ({ ok: false, code: 'tooManyOrganizationKeys', params: { max: 20 }, error: 'Too many keys' }) })} />)
        await click(button('Copy prompt'))
        expect(container.textContent).toContain('20')
        expect(copied).toEqual([])
    })

    it('says why the copy is not theirs to make', async () => {
        await render(<AgentSetupCard connection={connection({ blockReason: 'Only an owner can.' })} />)
        expect(button('Copy prompt').disabled).toBe(true)
        expect(await reasonOf(button('Copy prompt'))).toBe('Only an owner can.')
    })
})
