// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

// The shared folder and the proposals of the Brain: a read that failed used to pass for an empty folder,
// or for nothing to review (RER-1951).

vi.unmock('@/lib/boot/read-boot-part')
vi.unmock('@/lib/reads/read-from-hub')
vi.mock('@/app/api/_actions/brain.actions', () => ({}))
vi.mock('@/app/api/_actions/workspace-file.actions', () => ({}))
vi.mock('@/components/brain/BrainTopBar', () => ({ BrainTopBar: () => null }))
vi.mock('@/components/brain/BrainItemProperties', () => ({ BrainFilingProperties: () => null }))
vi.mock('@/components/files/FileDetail', () => ({ FileDetail: () => null }))
vi.mock('@/components/files/FileList', () => ({ FileList: ({ entries }: { entries?: { name: string }[] }) => (entries ? h('p', null, `main: ${entries.map(entry => entry.name).join() || 'empty'}`) : h('p', null, 'main: loading')) }))

const { BrainFolderView } = await import('./BrainFiles')
const { FolderRows } = await import('./BrainSidebarRows')
const { BrainProposalsPanel } = await import('./BrainProposalsPanel')
const { useSharedFilesTree } = await import('./useSharedFilesTree')

const filing = { boxes: [], coworkers: [], files: [] }
function Folder() {
    const files = useSharedFilesTree()
    return h('div', null, h(FolderRows, { dir: '', depth: 0, files, selection: null, onSelect: () => {} }), h(BrainFolderView, { path: '', files, filing, tagSuggestions: [], onFiled: () => {}, onSelect: () => {}, onUpload: () => {} }))
}

let root: Root
let host: HTMLDivElement
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const retries = () => [...host.querySelectorAll('button')].filter(button => button.textContent === 'Try again')

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
})

afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('the shared folder of the Brain', () => {
    it.each([
        ['failed', 100, () => { throw new Error('504') }],
        ['was never answered', READ_LIMIT_MS + 100, () => BLOCKED],
    ])('says a read that %s, in the list and beside it, then shows the folder on Try again', async (_, ms, wrong) => {
        answerHub(wrong)
        await act(async () => root.render(h(Folder)))
        await wait(ms)
        expect(retries()).toHaveLength(2)
        expect(host.textContent).not.toMatch(/No files yet|main:/)
        expect(host.querySelector('.animate-pulse')).toBeNull()

        answerHub(() => ({ entries: [{ name: 'report.txt', type: 'file', size: 1, modified: '' }], path: '' }))
        await act(async () => retries()[1].click())
        await wait(100)
        expect(host.textContent).toContain('main: report.txt')
        expect(retries()).toHaveLength(0)
    })
})

describe('the proposals of the Brain', () => {
    it('says a read that failed, never that nothing waits for a review', async () => {
        const onRetry = vi.fn()
        await act(async () => root.render(h(BrainProposalsPanel, { proposals: null, error: new Error('504'), onRetry, onDecided: () => {}, onOpenPage: () => {} })))
        expect(host.textContent).toContain('Could not load this')
        expect(host.textContent).not.toContain('All caught up')
        await act(async () => retries()[0].click())
        expect(onRetry).toHaveBeenCalledOnce()
    })
})
