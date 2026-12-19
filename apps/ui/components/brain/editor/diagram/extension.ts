import { Node, textblockTypeInputRule } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import type { MarkdownNodeSpec } from 'tiptap-markdown'

import { BrainDiagramView } from './BrainDiagramView'

export const DIAGRAM_LANGUAGE = 'mermaid'

export const DIAGRAM_STARTER = 'flowchart LR\n    A[Idea] --> B[Plan]\n    B --> C[Done]'

// A ```mermaid fence of the page's markdown: what an agent writes with brain_write is what the page
// draws, and what a person edits is what the agent reads back.
export const BrainDiagram = Node.create({
    name: 'brainDiagram',
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    isolating: true,
    priority: 110,

    parseHTML() {
        return [
            {
                tag: 'pre',
                priority: 60,
                preserveWhitespace: 'full',
                getAttrs: element => (element.querySelector(`code.language-${DIAGRAM_LANGUAGE}`) ? {} : false),
            },
        ]
    },

    renderHTML() {
        return ['pre', ['code', { class: `language-${DIAGRAM_LANGUAGE}` }, 0]]
    },

    addStorage() {
        const markdown: MarkdownNodeSpec = {
            serialize(state, node) {
                state.write(`\`\`\`${DIAGRAM_LANGUAGE}\n`)
                state.text(node.textContent, false)
                state.ensureNewLine()
                state.write('```')
                state.closeBlock(node)
            },
            parse: {},
        }
        return { markdown }
    },

    addInputRules() {
        return [textblockTypeInputRule({ find: /^```mermaid[\s\n]$/, type: this.type })]
    },

    addNodeView() {
        return ReactNodeViewRenderer(BrainDiagramView)
    },
})
