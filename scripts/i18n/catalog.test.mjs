import { describe, expect, it } from 'vitest'

import { displayWidth, ENGLISH_ONLY_NAMESPACES, headlineCaseProblems, isPageTitleKey, lengthProblem, maxLengthOf, metaLengthProblem, namespaces, notesFor, orphanNotes, renderedLength, targetLocales, translatedNamespaces } from './catalog.mjs'

describe('headlineCaseProblems', () => {
    it('accepts a headline-case title', () => {
        expect(headlineCaseProblems('AI Agents for Recruiting: Screening, Interviews, Follow-Up')).toEqual([])
        expect(headlineCaseProblems('Rerun vs n8n: AI Agents or Workflows? (2026)')).toEqual([])
        expect(headlineCaseProblems('Human in the Loop: Your AI Agent Asks Before It Acts')).toEqual([])
    })

    it('capitalizes a short word that opens the title or follows a colon', () => {
        expect(headlineCaseProblems('Computer Use: An AI Agent That Clicks Through Your Apps')).toEqual([])
        expect(headlineCaseProblems('Computer Use: an AI Agent')).toEqual(['an'])
    })

    it('names the words left in sentence case', () => {
        expect(headlineCaseProblems('Become a Rerun expert')).toEqual(['expert'])
        expect(headlineCaseProblems('AI agents for e-commerce')).toEqual(['agents', 'e-commerce'])
        expect(headlineCaseProblems('AI Agents for E-commerce')).toEqual([])
    })

    it('lets a short function word take either case', () => {
        expect(headlineCaseProblems('Write Daily Construction Site Reports with AI')).toEqual([])
        expect(headlineCaseProblems('Organize, Archive and Clean Up Your Files')).toEqual([])
        expect(headlineCaseProblems('How to Deploy AI Agents: A Step-by-Step Guide')).toEqual([])
    })

    it('skips ICU arguments, numbers and lowercase product names', () => {
        expect(headlineCaseProblems('{count, number}+ Tools and Integrations, Included in the Plan')).toEqual([])
        expect(headlineCaseProblems('AI Agents That Run 24/7 on Servers in Europe')).toEqual([])
    })
})

describe('metaLengthProblem', () => {
    it('lets a title and a description that fit in a search result through', () => {
        expect(metaLengthProblem('landingCompare.matchup.items.n8n.seo.title', 'n8n Alternative: AI Agents on Your AI Plan | Rerun')).toBeNull()
        expect(metaLengthProblem('landingPlans.seo.summary', 'x'.repeat(155))).toBeNull()
        expect(metaLengthProblem('landingGlossary.seo.term.metaTitle', 'What Is {term}?')).toBeNull()
        expect(metaLengthProblem('landingGlossary.seo.metaDescription', 'x'.repeat(156))).toContain('a meta description takes 155 at most')
        expect(metaLengthProblem('landingToolAiStatus.chatgpt.seo.title', 'x'.repeat(61))).toContain('a page title takes 60 at most')
        expect(metaLengthProblem('landingToolPromptOptimizer.seo.description', 'x'.repeat(156))).toContain('a meta description takes 155 at most')
        expect(metaLengthProblem('landingToolPromptOptimizer.tool.description', 'x'.repeat(156))).toBeNull()
    })

    it('refuses a title over 60 characters and a description over 155', () => {
        expect(metaLengthProblem('landingFeatures.items.tools.metaTitle', 'x'.repeat(61))).toBe('landingFeatures.items.tools.metaTitle: 61 characters, a page title takes 60 at most')
        expect(metaLengthProblem('landingFeatures.items.tools.metaDescription', 'x'.repeat(156))).toContain('a meta description takes 155 at most')
    })

    it('counts an argument as the few characters its value takes', () => {
        expect(renderedLength('From {price} a month, {trialDays}-day trial')).toBe('From XXXX a month, XXXX-day trial'.length)
    })

    it('leaves the strings shown on the page alone', () => {
        expect(metaLengthProblem('landingFeatures.items.tools.body', 'x'.repeat(400))).toBeNull()
    })
})

describe('isPageTitleKey', () => {
    it('matches the keys that become a page title', () => {
        expect(isPageTitleKey('landingFeatures.items.tools.metaTitle')).toBe(true)
        expect(isPageTitleKey('landingCompare.hub.seo.title')).toBe(true)
        expect(isPageTitleKey('landingCompare.matchup.items.n8n.seo.title')).toBe(true)
        expect(isPageTitleKey('landingCompare.models.items.claude.seo.title')).toBe(true)
        expect(isPageTitleKey('landingCompare.models.hub.seo.title')).toBe(true)
        expect(isPageTitleKey('landingPricing.lifetime.seo.title')).toBe(true)
        expect(isPageTitleKey('landingCommunity.metadata.program.title')).toBe(true)
        expect(isPageTitleKey('landingGlossary.seo.metaTitle')).toBe(true)
        expect(isPageTitleKey('landingGlossary.seo.term.metaTitle')).toBe(true)
    })

    it('leaves the headings shown on the page alone', () => {
        expect(isPageTitleKey('landingGlossary.preview.tabTitle')).toBe(false)
        expect(isPageTitleKey('landingCommunity.program.hero.title')).toBe(false)
        expect(isPageTitleKey('landingPricing.faq.title')).toBe(false)
    })
})

describe('targetLocales', () => {
    it('reads a locale with a region, written as a quoted key', () => {
        expect(targetLocales()).toContain('zh-TW')
        expect(targetLocales()).toContain('ko')
        expect(targetLocales()).toContain('ro')
        expect(targetLocales()).toContain('uk')
        expect(targetLocales()).toContain('nl')
        expect(targetLocales()).toContain('vi')
        expect(targetLocales()).toContain('ja')
        expect(targetLocales()).toContain('it')
        expect(targetLocales()).toContain('ru')
        expect(targetLocales()).toContain('bg')
        expect(targetLocales()).toContain('sr')
        expect(targetLocales()).toContain('mk')
        expect(targetLocales()).toContain('cs')
        expect(targetLocales()).toContain('pl')
        expect(targetLocales()).toContain('id')
        expect(targetLocales()).toContain('ms')
        expect(targetLocales()).not.toContain('en')
    })
})

describe('the length of the copy of rerun.build', () => {
    const glossary = { expansion: { fr: 1.15, ja: 1, zh: 0.7 } }
    const sentence = 'Your AI coworkers do the work while you sleep, every night, in every app you use.'

    it('counts a CJK, kana or Hangul character as two', () => {
        expect(displayWidth('Slack')).toBe(5)
        expect(displayWidth('保存しました')).toBe(12)
        expect(displayWidth('저장했어요')).toBe(10)
    })

    it('gives each language its natural room, plus a fifth', () => {
        expect(maxLengthOf(sentence, 'fr', glossary)).toBe(Math.floor(sentence.length * 1.15 * 1.2))
        expect(maxLengthOf(sentence, 'ja', glossary)).toBe(Math.floor(sentence.length * 1.2))
    })

    it('leaves a dozen characters to a short string', () => {
        expect(maxLengthOf('Pricing', 'fr', glossary)).toBe(Math.floor(7 * 1.15 + 12))
    })

    it('leaves out a plural or a select', () => {
        expect(maxLengthOf('{count, plural, one {# coworker} other {# coworkers}}', 'fr', glossary)).toBeNull()
    })

    it('counts the tags of a string at their own length where a language takes less room than English', () => {
        const tagged = 'Plug your <keep><chatgpt>ChatGPT</chatgpt>,</keep> plan into Rerun.'
        const tags = '<keep><chatgpt></chatgpt></keep>'.length
        const room = (tagged.length - tags) * 0.7 + tags
        expect(maxLengthOf(tagged, 'zh', glossary)).toBe(Math.floor(Math.max(room * 1.2, room + 12)))
        expect(maxLengthOf(tagged, 'fr', glossary)).toBe(Math.floor(tagged.length * 1.15 * 1.2))
    })

    it('leaves out a plural the translation adds on a bare argument', () => {
        const translation = 'لمدة {trialDays, plural, zero {# يوم} one {يوم واحد} two {يومين} few {# أيام} many {# يومًا} other {# يوم}}، ثم Pro'
        expect(lengthProblem({ key: 'landingPlans.plans.trial.priceNote', source: 'for {trialDays} days, then Pro', translation, locale: 'ar', glossary })).toBeNull()
    })

    it('refuses a landing string past its room', () => {
        const longer = 'Vos coworkers IA font tout le travail à votre place pendant que vous dormez paisiblement, chaque nuit de la semaine, dans toutes vos apps.'
        expect(lengthProblem({ key: 'landingHome.hero.title', source: sentence, translation: longer, locale: 'fr', glossary })).toMatch(/too long/)
        expect(lengthProblem({ key: 'landingHome.hero.title', source: sentence, translation: 'Vos coworkers IA travaillent pendant que vous dormez, chaque nuit, dans toutes vos apps.', locale: 'fr', glossary })).toBeNull()
    })

    it('holds the strings of the app to the looser rule they always had', () => {
        const translation = 'x'.repeat(sentence.length + 20)
        expect(lengthProblem({ key: 'landingHome.hero.title', source: sentence, translation, locale: 'ja', glossary })).toMatch(/too long/)
        expect(lengthProblem({ key: 'chat.composer.placeholder', source: sentence, translation, locale: 'ja', glossary })).toBeNull()
    })

    it('leaves the length of a plural of the app alone, whose branches a language may need more of than English', () => {
        const source = '{count, plural, one {# app} other {# apps}}'
        const translation = '{count, plural, one {# приложение} few {# приложения} many {# приложений} other {# приложения}}'
        expect(lengthProblem({ key: 'vault.apps.appCount', source, translation, locale: 'ru', glossary })).toBeNull()
        expect(lengthProblem({ key: 'vault.apps.search', source: 'Search apps', translation: 'Rechercher parmi toutes les applications disponibles', locale: 'fr', glossary })).toMatch(/too long/)
    })
})

describe('translatedNamespaces', () => {
    it('leaves out the namespaces read only by the English pages of rerun.build', () => {
        const translated = translatedNamespaces()
        expect(translated).toContain('landingHome')
        expect(translated).toContain('landingBlog')
        for (const ns of ENGLISH_ONLY_NAMESPACES) expect(translated).not.toContain(ns)
    })

    it('names only namespaces of the English source', () => {
        for (const ns of ENGLISH_ONLY_NAMESPACES) expect(namespaces()).toContain(ns)
    })
})

describe('notesFor', () => {
    const context = { 'composer.placeholder': 'Empty input.', composer: 'The chat input.', compose: 'Another group.' }

    it('gives the note of the group, then the one of the key', () => {
        expect(notesFor(context, 'composer.placeholder')).toEqual(['The chat input.', 'Empty input.'])
    })

    it('gives the note of the group to a key that has none', () => {
        expect(notesFor(context, 'composer.send.label')).toEqual(['The chat input.'])
    })

    it('gives nothing to a key no note covers', () => {
        expect(notesFor(context, 'composerTitle')).toEqual([])
    })
})

describe('orphanNotes', () => {
    it('names the notes whose string left the source, and keeps those of a key or of a group of keys', () => {
        const tree = {
            _context: { 'composer.placeholder': 'Empty input.', composer: 'The chat input.', 'composer.gone': 'Removed.', compose: 'Not a group.' },
            composer: { placeholder: 'Message' },
        }
        expect(orphanNotes(tree)).toEqual(['composer.gone', 'compose'])
    })

    it('finds none without notes', () => {
        expect(orphanNotes({ title: 'Home' })).toEqual([])
    })
})
