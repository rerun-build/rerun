import { describe, expect, it } from 'vitest'

import { hasInlineMath, readInlineMath } from './markdown-math.js'

describe('readInlineMath', () => {
    it('reads a formula the text opens on', () => {
        expect(readInlineMath('$E=mc^2$ is famous')).toEqual({ raw: '$E=mc^2$', tex: 'E=mc^2' })
        expect(readInlineMath('$x$.')).toEqual({ raw: '$x$', tex: 'x' })
        expect(readInlineMath(String.raw`$\frac{a}{b} + \$3$`)).toEqual({ raw: String.raw`$\frac{a}{b} + \$3$`, tex: String.raw`\frac{a}{b} + \$3` })
    })

    it('reads a formula that ends on an escaped character', () => {
        expect(readInlineMath(String.raw`$\|x\|$ is the norm`)?.tex).toBe(String.raw`\|x\|`)
        expect(readInlineMath(String.raw`$\{1,2\}$`)?.tex).toBe(String.raw`\{1,2\}`)
        expect(readInlineMath(String.raw`$20\%$`)?.tex).toBe(String.raw`20\%`)
        expect(readInlineMath(String.raw`$5 or \$10 and $x$`)).toBeNull()
    })

    it('leaves prices and loose dollars alone', () => {
        expect(readInlineMath('$5 and $10')).toBeNull()
        expect(readInlineMath('$5-$10')).toBeNull()
        expect(readInlineMath('$ x$')).toBeNull()
        expect(readInlineMath('$x $')).toBeNull()
        expect(readInlineMath('$$x$$')).toBeNull()
        expect(readInlineMath('$x\ny$')).toBeNull()
        expect(readInlineMath('$5')).toBeNull()
    })
})

describe('hasInlineMath', () => {
    it('finds a formula anywhere in a text', () => {
        expect(hasInlineMath('The energy is $E=mc^2$.')).toBe(true)
        expect(hasInlineMath('$\\alpha$ first')).toBe(true)
        expect(hasInlineMath(String.raw`Let $x \in \{0,1\}$ be a bit.`)).toBe(true)
    })

    it('finds none in prices, escaped dollars or display math', () => {
        expect(hasInlineMath('It costs $5 and $10 a month.')).toBe(false)
        expect(hasInlineMath(String.raw`Between \$5 and \$10`)).toBe(false)
        expect(hasInlineMath('$$x^2$$')).toBe(false)
        expect(hasInlineMath('No money here.')).toBe(false)
    })
})
