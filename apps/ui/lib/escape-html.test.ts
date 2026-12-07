import { describe, expect, it } from 'vitest'

import { escapeHtml } from './escape-html'

describe('escapeHtml', () => {
    it('neutralises every character that opens markup', () => {
        expect(escapeHtml(`<img src=x onerror="alert('1')">&`)).toBe('&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;')
    })

    it('keeps a quoted attribute value closed', () => {
        expect(`<span data-label="${escapeHtml('say "hi" & <go>')}">`).toBe('<span data-label="say &quot;hi&quot; &amp; &lt;go&gt;">')
    })

    it('leaves plain text untouched', () => {
        expect(escapeHtml('M12 2v20 1.5')).toBe('M12 2v20 1.5')
    })
})
