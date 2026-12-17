import { describe, expect, it } from 'vitest'

import { decodeEntities, htmlToText, stripHtml } from './html-text.js'

const PRODUCT = '<p>Coussin <strong>anti-chute</strong>&nbsp;pour b&eacute;b&eacute;</p><ul><li>Doux</li><li>L&#233;ger &amp; lavable</li></ul><script>track()</script>'

describe('htmlToText', () => {
    it('keeps paragraphs and list items on their own lines, without scripts', () => {
        expect(htmlToText(PRODUCT)).toBe('Coussin anti-chute pour bébé\n\n- Doux\n- Léger & lavable')
        expect(htmlToText('<style>.a{}</style><div>One</div><div>Two</div>\n\n\n<p>Three</p>')).toBe('One\nTwo\n\nThree')
        expect(htmlToText('<br>line<br/>break')).toBe('line\nbreak')
    })

    it('joins the text around an inline tag', () => {
        expect(htmlToText('a<b>c</b>d')).toBe('acd')
    })
})

describe('stripHtml', () => {
    it('flattens everything onto one line and leaves the entities as written', () => {
        expect(stripHtml(PRODUCT)).toBe('Coussin anti-chute &nbsp;pour b&eacute;b&eacute; Doux L&#233;ger &amp; lavable')
        expect(stripHtml('a<b>c</b>d')).toBe('a c d')
        expect(stripHtml('<SCRIPT type="x">bad()</SCRIPT>ok')).toBe('ok')
        expect(stripHtml('  spaced\t\ttext  ')).toBe('spaced text')
    })
})

describe('decodeEntities', () => {
    it('decodes the common named entities, French accents included', () => {
        expect(decodeEntities('Tom &amp; Jerry &lt;3 &quot;quoted&quot; &apos;x&apos; &#39;y&#39;')).toBe(`Tom & Jerry <3 "quoted" 'x' 'y'`)
        expect(decodeEntities('&rsquo;Caf&eacute;&hellip; &mdash; &euro;5')).toBe('’Café… — €5')
    })

    it('decodes once, and leaves an unknown entity as written', () => {
        expect(decodeEntities('&amp;lt; &unknown; &AMP;')).toBe('&lt; &unknown; &')
    })

    it('leaves a code point it cannot write as written instead of throwing', () => {
        expect(decodeEntities('&#x1F600; &#128512; &#0; &#x110000; &#99999999;')).toBe('😀 😀 &#0; &#x110000; &#99999999;')
    })
})
