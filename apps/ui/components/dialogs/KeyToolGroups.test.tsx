// @vitest-environment happy-dom
import type { ToolAccess } from '@/lib/mcp/key-access'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { KeyToolGroups } = await import('./KeyToolGroups')

MotionGlobalConfig.skipAnimations = true

const NOTHING: ToolAccess = { coworkers: 'none', conversations: 'none', memory: 'none', databases: 'none', automations: 'none', vault: 'none' }

let container: HTMLDivElement
let root: Root
let levels: ToolAccess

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

function draw(next: ToolAccess) {
    levels = next
    root.render(createElement(KeyToolGroups, { levels: next, onLevelsChange: draw }))
}

const mount = (start: Partial<ToolAccess>) => act(async () => draw({ ...NOTHING, ...start }))

const choice = (label: string) => container.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${label}"]`)
const lit = (label: string) => choice(label)?.querySelector('[aria-checked="true"]')?.getAttribute('data-value') ?? null

async function choose(label: string, level: string) {
    const option = choice(label)?.querySelector<HTMLElement>(`[data-value="${level}"]`)
    if (!option) throw new Error(`no ${level} on ${label}`)
    await act(async () => option.click())
}

async function unfold(group: string) {
    const header = [...container.querySelectorAll<HTMLElement>('button[aria-expanded]')].find(button => button.textContent === group)
    if (!header) throw new Error(`no group ${group}`)
    await act(async () => header.click())
}

async function search(text: string) {
    const input = container.querySelector('input')
    if (!input) throw new Error('no search')
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

describe('KeyToolGroups', () => {
    it('picks one tool of a group, whose level then reads as none of the three', async () => {
        await mount({})
        await unfold('Conversations')
        await choose('send_message', 'write')

        expect(levels).toEqual({ ...NOTHING, conversations: ['send_message'] })
        expect(lit('Conversations')).toBeNull()
        expect(lit('send_message')).toBe('write')
        expect(lit('delete_conversation')).toBe('none')
    })

    it('puts a group back on a level once exactly its tools are picked', async () => {
        await mount({})
        await unfold('Automations')
        await choose('list_schedules', 'read')
        await choose('list_triggers', 'read')

        expect(levels.automations).toBe('read')
        expect(lit('Automations')).toBe('read')
    })

    it('keeps the other tools of a group on Write when one is taken out', async () => {
        await mount({ databases: 'write' })
        await unfold('Databases')
        await choose('db_execute', 'none')

        expect(levels.databases).toEqual(['list_tables', 'db_query', 'list_space_tables', 'space_db_query', 'space_db_execute'])
    })

    it('opens on the groups whose tools were picked', async () => {
        await mount({ conversations: ['send_message'] })

        expect(lit('send_message')).toBe('write')
        expect(choice('db_query')).toBeNull()
    })

    it('leaves only the tools found to set during a search, never a whole group', async () => {
        await mount({})
        await search('send mess')

        expect([...container.querySelectorAll('[role="radiogroup"]')].map(group => group.getAttribute('aria-label'))).toEqual(['send_message'])
        await choose('send_message', 'write')
        expect(levels).toEqual({ ...NOTHING, conversations: ['send_message'] })

        await search('nothing like it')
        expect(container.textContent).toContain('No tool matches.')
    })
})
