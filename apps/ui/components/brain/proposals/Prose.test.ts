import { describe, expect, it } from 'vitest'

import { proseBlocks } from './Prose'

describe('proposal prose', () => {
    it('keeps a fenced diagram whole between its lines', () => {
        const markdown = ['## Flow', '- A step', '```mermaid', 'flowchart LR', '    A --> B', '```', 'After.'].join('\n')
        expect(proseBlocks(markdown)).toEqual([
            { kind: 'heading', text: 'Flow' },
            { kind: 'bullet', text: 'A step' },
            { kind: 'fence', language: 'mermaid', text: 'flowchart LR\n    A --> B' },
            { kind: 'text', text: 'After.' },
        ])
    })

    it('reads an unclosed fence to the end, and a bare fence as code', () => {
        expect(proseBlocks('```\nplain\n- not a bullet')).toEqual([{ kind: 'fence', language: '', text: 'plain\n- not a bullet' }])
    })
})
