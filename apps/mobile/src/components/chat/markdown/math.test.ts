import { markdownWithMath, texToUnicode } from './math'

describe('markdownWithMath', () => {
    it('reads a $$ formula followed by text as inline, never as a block running to the next $$', () => {
        const tokens = markdownWithMath.lexer(['$$E=mc^2$$ is the formula.', '', 'Text', '', '$$y$$'].join('\n')).filter(token => token.type !== 'space')
        expect(tokens.map(token => token.type)).toEqual(['paragraph', 'paragraph', 'blockMath'])
        expect(tokens[2]).toMatchObject({ text: 'y' })
    })
})

describe('texToUnicode', () => {
    it('writes the common LaTeX of an answer in Unicode', () => {
        expect(texToUnicode('E=mc^2')).toBe('E=mc²')
        expect(texToUnicode('x_1 + x_{10}')).toBe('x₁ + x₁₀')
        expect(texToUnicode('\\alpha \\leq \\beta \\times \\pi')).toBe('α ≤ β × π')
        expect(texToUnicode('\\frac{a}{b}')).toBe('a⁄b')
        expect(texToUnicode('\\frac{a+1}{2}')).toBe('(a+1)⁄2')
        expect(texToUnicode('\\sqrt{2} \\cdot \\sqrt[3]{x+1}')).toBe('√2 · ³√(x+1)')
        expect(texToUnicode('\\sum_{i=1}^{n} i')).toBe('∑ᵢ₌₁ⁿ i')
        expect(texToUnicode('\\int_0^1 x^2\\,dx')).toBe('∫₀¹ x² dx')
        expect(texToUnicode('\\lim_{x \\to \\infty} \\left( 1 + \\frac{1}{x} \\right)^x')).toBe('lim_(x → ∞) ( 1 + 1⁄x )ˣ')
        expect(texToUnicode('x \\in \\mathbb{R}, \\text{for all } y')).toBe('x ∈ ℝ, for all  y')
    })

    it('keeps as source what it does not know', () => {
        expect(texToUnicode('\\begin{pmatrix} a \\end{pmatrix}')).toBe('\\begin{pmatrix} a \\end{pmatrix}')
        expect(texToUnicode('e^{i\\theta}')).toBe('e^(iθ)')
    })
})
