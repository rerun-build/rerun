import { describe, expect, it } from 'vitest'

import { LINEAR_BUDGET_MS, elapsedMs } from '../test/time-budget'
import { bubblesOfBlocks } from './chat-bubbles.js'

const framesOf = (blocks: string[]) => bubblesOfBlocks(blocks).map(bubble => bubble.frame)

describe('bubblesOfBlocks', () => {
    it('frames a table on its own, whatever the pipes and blanks of its delimiter row', () => {
        expect(framesOf(['Intro', '| a | b |\n| --- | :-: |\n| 1 | 2 |'])).toEqual(['bubble', 'bare'])
        expect(framesOf(['Intro', 'a | b\n--- |:---\n1 | 2'])).toEqual(['bubble', 'bare'])
        expect(framesOf(['Intro', 'a | b\n- - | ---\nmore'])).toEqual(['bubble'])
    })

    it('holds back a table whose delimiter row is still streaming', () => {
        expect(framesOf(['Intro', '| a | b |\n| :'])).toEqual(['bubble', 'bare'])
        expect(framesOf(['Intro', '| a | b |\n| x'])).toEqual(['bubble'])
    })

    it('waits for the first characters of an image or a heading to settle', () => {
        expect(framesOf(['Intro', '![chart](https://x.test/a.png  \n '])).toEqual(['bubble'])
        expect(framesOf(['Intro', '##  '])).toEqual(['bubble'])
        expect(framesOf(['Intro', '![chart] x'])).toEqual(['bubble'])
        expect(bubblesOfBlocks(['Intro', '![chart] x'])[0].markdown).toContain('![chart] x')
    })

    it.each(['More.', '## Next', '| a | b |\n| --- | --- |\n| 1 | 2 |'])('marks the section a horizontal rule stands before, and only that one: %j', section => {
        expect(bubblesOfBlocks(['Intro', '---', section, '```sh\npnpm build\n```']).map(bubble => bubble.afterRule)).toEqual([undefined, true, undefined])
    })

    it('marks the first section of an answer that opens on a rule', () => {
        expect(bubblesOfBlocks(['---', 'Intro', 'More.'])).toEqual([{ markdown: 'Intro\n\nMore.', frame: 'bubble', afterRule: true }])
    })
})

// The blocks are a model's answer, streamed: each is read in one pass, whatever it holds.
describe('bubble readers read long text in one pass', () => {
    const blanks = ' '.repeat(100_000)
    const cases: [string, () => unknown][] = [
        ['a delimiter row of blanks', () => bubblesOfBlocks(['a | b\n' + blanks + 'x'])],
        ['a streamed delimiter row of blanks', () => bubblesOfBlocks(['a', '| a\n' + blanks + 'x'])],
        ['a streamed image of blanks', () => bubblesOfBlocks(['a', '![' + blanks + '\nx'])],
        ['a streamed address of blanks', () => bubblesOfBlocks(['a', '![a](' + blanks + '\nx'])],
    ]
    for (const [name, run] of cases) {
        it(name, () => {
            expect(elapsedMs(run)).toBeLessThan(LINEAR_BUDGET_MS)
        })
    }
})
