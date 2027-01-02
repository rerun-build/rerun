// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const dialog = vi.hoisted(() => ({ dismissible: true, leave: () => {} }))
const rich = vi.hoisted(() => ({ emit: (_markdown: string) => {} }))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/dialogs/DialogHeaderBar', () => ({ DialogHeaderBar: () => null }))
vi.mock('@/components/ui/dialog', () => {
    const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
    const Dialog = ({ children, dismissible = true, onOpenChange }: { children?: ReactNode; dismissible?: boolean; onOpenChange: (open: boolean) => void }) => {
        dialog.dismissible = dismissible
        dialog.leave = () => onOpenChange(false)
        return <div>{children}</div>
    }
    return { Dialog, DialogContent: Pass, DialogFooter: Pass }
})
// The error fades in; happy-dom cancels each animation with an AbortError.
vi.mock('@rerun/ui/motion', async original => ({
    ...(await original<object>()),
    Appear: ({ show, children }: { show: boolean; children: ReactNode }) => show && children,
}))
vi.mock('@rerun/ui/rich-text-editor', () => ({
    RichTextEditor: ({ onChange }: { onChange: (markdown: string) => void }) => {
        rich.emit = onChange
        return null
    },
}))
vi.mock('@/components/dialogs/ConfirmDialog', () => ({
    ConfirmDialog: ({ title, confirmLabel, cancelLabel, onConfirm, onOpenChange }: { title: string; confirmLabel: string; cancelLabel: string; onConfirm: () => void; onOpenChange: (open: boolean) => void }) => (
        <div role="alertdialog" aria-label={title}>
            <button onClick={() => onOpenChange(false)}>{cancelLabel}</button>
            <button onClick={onConfirm}>{confirmLabel}</button>
        </div>
    ),
}))

const { MarkdownEditorDialog } = await import('./markdown-editor-dialog')

// What the rich editor would rewrite: a first-level title, a table, tags, a line break.
const PROMPT = '# Role\n\n<rules>\nNever invent.\nQuote the page.\n</rules>\n\n| Tier | Price |\n|---|---|\n| Pro | 20 |\n'

describe('MarkdownEditorDialog', () => {
    let root: Root
    let host: HTMLElement
    const onClose = vi.fn()
    const onOpenChange = vi.fn()

    const show = (mode: 'rich' | 'source' | 'read', onSave?: (markdown: string) => Promise<string | null>, emptyReason?: string) =>
        act(async () => root.render(<MarkdownEditorDialog open onOpenChange={onOpenChange} title="Instructions" initialValue={PROMPT} mode={mode} onClose={onClose} onSave={onSave} emptyReason={emptyReason} />))
    const button = (label: string) => [...host.querySelectorAll('button')].find(each => each.textContent === label)
    const click = (label: string) => act(async () => button(label)!.click())
    const field = () => host.querySelector('textarea')!
    const write = (text: string) =>
        act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text)
            field().dispatchEvent(new Event('input', { bubbles: true }))
        })
    const leave = () => act(async () => dialog.leave())
    const asking = () => host.querySelector('[role="alertdialog"]') !== null
    const reloadHeld = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
        onClose.mockClear()
        onOpenChange.mockClear()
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
        await write(`${PROMPT}Be brief.`)
        expect(reloadHeld()).toBe(false)
        await click('done')
        expect(onClose).toHaveBeenCalledWith(`${PROMPT}Be brief.`)
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('hands nothing back when it is only read', async () => {
        await show('read')
        expect(host.querySelector('textarea')).toBeNull()
        await click('done')
        expect(onClose).not.toHaveBeenCalled()
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('hands the original back from the rich editor until it is really edited', async () => {
        await show('rich')
        await act(async () => rich.emit('normalized'))
        await click('done')
        expect(onClose).toHaveBeenLastCalledWith(PROMPT)

        await act(async () => rich.emit('normalized, then edited'))
        await click('done')
        expect(onClose).toHaveBeenLastCalledWith('normalized, then edited')
    })

    describe('when it saves', () => {
        const onSave = vi.fn<(markdown: string) => Promise<string | null>>()
        beforeEach(() => void onSave.mockReset().mockResolvedValue(null))

        it.each([
            ['an edited text as it is written', `${PROMPT}Be brief.`],
            ['an emptied text', ''],
        ])('saves %s, then closes', async (_, text) => {
            await show('source', onSave)
            expect(button('save')!.disabled).toBe(true)
            await write(text)
            await click('save')
            expect(onSave).toHaveBeenCalledExactlyOnceWith(text)
            expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
            expect(asking()).toBe(false)
        })

        it('stays open on the text and says why it was not saved', async () => {
            onSave.mockResolvedValueOnce('The engine did not answer')
            await show('source', onSave)
            await write('Be brief.')
            await click('save')
            expect(host.querySelector('[role="alert"]')?.textContent).toBe('The engine did not answer')
            expect(field().value).toBe('Be brief.')
            expect(onOpenChange).not.toHaveBeenCalled()
        })

        it('gives the editor back when the save throws', async () => {
            onSave.mockRejectedValueOnce(new Error('offline'))
            await show('source', onSave)
            await write('Be brief.')
            await click('save')
            expect(host.querySelector('[role="alert"]')?.textContent).toBe('generic')
            expect(field().value).toBe('Be brief.')
            expect(onOpenChange).not.toHaveBeenCalled()

            await click('cancel')
            await click('discard')
            expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
        })

        it.each(['', ' \n '])('does not save %j where a text is required', async text => {
            await show('source', onSave, 'required')
            await write(text)
            expect(button('save')!.disabled).toBe(true)
            await write('Be brief.')
            expect(button('save')!.disabled).toBe(false)
        })

        it('does not close while the text is being saved', async () => {
            let land!: (refused: string | null) => void
            onSave.mockReturnValueOnce(new Promise(resolve => (land = resolve)))
            await show('source', onSave)
            await write('Be brief.')
            await act(async () => button('save')!.click())
            await leave()
            expect(asking()).toBe(false)
            expect(onOpenChange).not.toHaveBeenCalled()
            await act(async () => land(null))
            expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
        })

        it('closes at once when nothing was edited', async () => {
            await show('source', onSave)
            expect(dialog.dismissible).toBe(true)
            expect(reloadHeld()).toBe(false)
            await leave()
            expect(asking()).toBe(false)
            expect(onOpenChange).toHaveBeenCalledWith(false)
        })

        it('asks before an edited text is thrown away, and holds a reload back', async () => {
            await show('source', onSave)
            await write('Be brief.')
            expect(dialog.dismissible).toBe(false)
            expect(reloadHeld()).toBe(true)

            await leave()
            expect(asking()).toBe(true)
            await click('keepEditing')
            expect(asking()).toBe(false)
            expect(field().value).toBe('Be brief.')
            expect(onOpenChange).not.toHaveBeenCalled()

            await click('cancel')
            await click('discard')
            expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
            expect(onSave).not.toHaveBeenCalled()
        })
    })
})
