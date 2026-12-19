// @vitest-environment happy-dom
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'

import { DIAGRAM_STARTER } from './diagram/extension'
import { brainExtensions, editorMarkdown } from './extensions'
import { slashItems, type EditorTranslator } from './menu-items'

const t = ((key: string) => (key === 'slash.diagram' ? 'Diagram' : key)) as unknown as EditorTranslator

describe('the slash menu', () => {
    it('finds /Diagram and turns the typed command into a starter mermaid diagram', () => {
        const [item] = slashItems('diag', () => {}, t)
        expect(item?.id).toBe('diagram')

        const editor = new Editor({ extensions: brainExtensions(), content: '/diag' })
        const end = editor.state.doc.content.size - 1
        item!.run(editor, { from: 1, to: end })
        const out = editorMarkdown(editor)
        editor.destroy()
        expect(out).toBe(`\`\`\`mermaid\n${DIAGRAM_STARTER}\n\`\`\``)
    })
})
