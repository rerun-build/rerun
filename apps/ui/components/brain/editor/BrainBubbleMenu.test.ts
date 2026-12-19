// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'

import { formatsSelection } from './BrainBubbleMenu'
import { brainExtensions } from './extensions'

function selectInside(editor: Editor, index: number) {
    let start = 0
    editor.state.doc.forEach((_node, offset, i) => {
        if (i === index) start = offset + 1
    })
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, start + 4)))
    return formatsSelection(editor, editor.state)
}

describe('the bubble menu', () => {
    it('formats prose, never the source of a diagram nor a code block', () => {
        const editor = new Editor({ extensions: brainExtensions(), content: 'Some prose here.\n\n```mermaid\nflowchart LR\n```\n\n```ts\nconst a = 1\n```' })
        const shown = [0, 1, 2].map(index => selectInside(editor, index))
        editor.destroy()
        expect(shown).toEqual([true, false, false])
    })
})
