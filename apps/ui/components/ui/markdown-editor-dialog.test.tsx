// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))
vi.mock('@/components/ui/dialog', () => {
    const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    return { Dialog: Pass, DialogContent: Pass, DialogFooter: Pass }
})

const { MarkdownEditorDialog } = await import('./markdown-editor-dialog')

// What the rich editor would rewrite: a first-level title, a table, tags, a line break.
const PROMPT = '# Role\n\n<rules>\nNever invent.\nQuote the page.\n</rules>\n\n| Tier | Price |\n|---|---|\n| Pro | 20 |\n'

describe('MarkdownEditorDialog', () => {
    let root: Root
    let host: HTMLElement
    const onClose = vi.fn()

    const show = (mode: 'source' | 'read') => act(async () => root.render(<MarkdownEditorDialog open onOpenChange={() => {}} title="Instructions" initialValue={PROMPT} mode={mode} onClose={onClose} />))
    const done = () => act(async () => [...host.querySelectorAll('button')].at(-1)?.click())

    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
        onClose.mockClear()
        host = document.body.appendChild(document.createElement('div'))
        root = createRoot(host)
    })
    afterEach(async () => {
        await act(async () => root.unmount())
        host.remove()
        vi.unstubAllGlobals()
    })

    it('hands a prompt edited as plain text back with nothing else changed', async () => {
        await show('source')
        const field = host.querySelector('textarea')!
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, `${PROMPT}Be brief.`)
            field.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await done()
        expect(onClose).toHaveBeenCalledWith(`${PROMPT}Be brief.`)
    })

    it('hands nothing back when it is only read', async () => {
        await show('read')
        expect(host.querySelector('textarea')).toBeNull()
        await done()
        expect(onClose).not.toHaveBeenCalled()
    })
})
