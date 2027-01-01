// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A server created in a coworker's MCP tab goes to the Vault, its keys with it: nothing lands in the
// coworker's own .env, or the entry and the coworker would each hold a copy of the key.

const mocks = vi.hoisted(() => ({ updateAgentKeysAction: vi.fn(async () => ({ success: true })) }))

vi.mock('@/app/api/_actions/agent.actions', () => ({ updateAgentKeysAction: mocks.updateAgentKeysAction }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'error' }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => undefined }))
vi.mock('@/hooks/useAgentVariables', () => ({ useAgentVariables: () => ({ markDefined: vi.fn() }) }))
vi.mock('@/components/computers/ComputerSelect', () => ({ ComputerSelect: () => null }))
vi.mock('@/components/ui/tooltip', () => ({ TooltipDisabledReason: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/field', () => ({ Field: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/input', () => ({ Input: ({ label, value, onChange }: Record<string, unknown>) => createElement('input', { 'data-field': label, value, onChange }) }))
vi.mock('@/components/agent/McpVarTextarea', () => ({
    McpVarTextarea: ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => createElement('textarea', { 'data-field': label, value, onChange: (event: { target: { value: string } }) => onChange(event.target.value) }),
}))

const { McpServerEditor } = await import('./McpServerEditor')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    mocks.updateAgentKeysAction.mockClear()
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

function type(field: string, value: string) {
    const element = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${field}"]`)
    if (!element) throw new Error(`No field ${field}`)
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set
    setter?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
}

async function create(fields: Record<string, string>, taken: string[] = []) {
    const onSave = vi.fn(async () => ({ success: true }))
    const save = vi.fn(async () => ({ success: true }))
    await act(async () => root.render(createElement(McpServerEditor, { agentId: 'agent-1', onSave, onDone: vi.fn(), onBack: vi.fn(), vault: { taken: new Set(taken), save } })))
    await act(async () => {
        for (const [field, value] of Object.entries(fields)) type(field, value)
    })
    const button = [...container.querySelectorAll('button')].find(candidate => candidate.textContent === 'createServer')
    await act(async () => button?.click())
    return { onSave, save }
}

describe('McpServerEditor', () => {
    it('sends a new server to the Vault, with its key, and writes nothing to the coworker', async () => {
        const { onSave, save } = await create({ name: 'everything', command: 'npx', arguments: '-y\n@modelcontextprotocol/server-everything', environment: 'API_KEY=sk_live_51HxQwErTyUiOpAsDfGhJkL' })

        expect(save).toHaveBeenCalledWith([{ name: 'everything', command: 'npx', args: ['-y', '@modelcontextprotocol/server-everything'], env: [{ name: 'API_KEY', value: 'sk_live_51HxQwErTyUiOpAsDfGhJkL' }] }])
        expect(mocks.updateAgentKeysAction).not.toHaveBeenCalled()
        expect(onSave).not.toHaveBeenCalled()
    })

    it('keeps on the coworker a server named like one it already has', async () => {
        const { onSave, save } = await create({ name: 'everything', command: 'npx', environment: 'API_KEY=sk_live_51HxQwErTyUiOpAsDfGhJkL' }, ['everything'])

        expect(save).not.toHaveBeenCalled()
        expect(mocks.updateAgentKeysAction).toHaveBeenCalledOnce()
        expect(onSave).toHaveBeenCalledOnce()
    })

    it('keeps on the coworker a server reading a variable of its own', async () => {
        const { onSave, save } = await create({ name: 'everything', command: 'npx', environment: 'API_KEY=${ACME_KEY}' })

        expect(save).not.toHaveBeenCalled()
        expect(onSave).toHaveBeenCalledOnce()
    })

    const radio = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(option => option.textContent === name)!

    it('asks for an address once the transport is not stdio', async () => {
        await create({})
        expect(container.querySelector('[data-field="url"]')).toBeNull()
        await act(async () => radio('http').click())
        expect(radio('http').getAttribute('aria-checked')).toBe('true')
        expect(container.querySelector('[data-field="url"]')).not.toBeNull()
        expect(container.querySelector('[data-field="command"]')).toBeNull()
    })

    it('locks the transport of a server an app owns', async () => {
        await act(async () => root.render(createElement(McpServerEditor, { agentId: 'agent-1', readOnly: true, onSave: vi.fn(), onDone: vi.fn(), onBack: vi.fn() })))
        expect(['stdio', 'sse', 'http'].every(name => radio(name).disabled)).toBe(true)
    })
})
