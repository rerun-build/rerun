// @vitest-environment happy-dom
import type { CheckinEntry, ForemanCheckins } from '@rerun/contracts'
import { NextIntlClientProvider } from 'next-intl'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import common from '@rerun/i18n/messages/en/common.json'
import dialogs from '@rerun/i18n/messages/en/dialogs.json'
import workspaceView from '@rerun/i18n/messages/en/workspaceView.json'

vi.mock('@/app/api/_actions/foreman-checkins.actions', () => ({}))
vi.mock('@/components/agent/sheet/AgentCard', () => ({ CardRowButton: () => null }))
vi.mock('@/components/agent/sheet/AgentView', () => ({ AgentViewHeader: () => null }))

const { ForemanCheckinsView } = await import('./ForemanCheckins')

const NOW = new Date('2026-12-15T10:00:00.000Z')
const done: CheckinEntry = { runId: 'r1', sessionId: 's1', status: 'done', startedAt: '2026-12-15T08:00:00.000Z', reason: 'pulse', note: 'Nothing to say.' }
const underWay: CheckinEntry = { runId: 'r2', sessionId: 's2', status: 'running', startedAt: '2026-12-15T09:59:00.000Z', reason: 'manual' }
const checkinsOf = (entries: CheckinEntry[]): ForemanCheckins => ({ proactive: { enabled: true, connectionId: null, model: null }, available: true, checkins: entries, nextAt: null })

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

const show = (entries: CheckinEntry[], supported = true) => {
    const onClear = vi.fn()
    act(() =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ common, dialogs, workspaceView }} timeZone="UTC">
                <ForemanCheckinsView checkins={checkinsOf(entries)} running={false} onEnabledChange={vi.fn()} onRunNow={vi.fn()} clear={{ supported, pending: false, onClear }} now={NOW} />
            </NextIntlClientProvider>
        )
    )
    return onClear
}
const button = (label: string) => [...document.querySelectorAll('button')].find(element => element.textContent === label)

describe('clearing the Recent check-ins', () => {
    it('asks first, then clears', () => {
        const onClear = show([underWay, done])
        expect(button('Clear')?.disabled).toBe(false)
        act(() => button('Clear')?.click())
        expect(document.body.textContent).toContain('Clear the recent check-ins?')
        const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(element => element.textContent === 'Clear') as HTMLButtonElement
        act(() => confirm.click())
        expect(onClear).toHaveBeenCalledOnce()
    })

    it('stays off with nothing finished to clear', () => {
        show([underWay])
        expect(button('Clear')?.disabled).toBe(true)
        show([])
        expect(button('Clear')?.disabled).toBe(true)
    })

    it('stays off on a machine that cannot clear them yet', () => {
        show([done], false)
        expect(button('Clear')?.disabled).toBe(true)
    })
})
