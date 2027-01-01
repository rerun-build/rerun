import { describe, expect, it } from 'vitest'

import { EXPERT_PROFILE_LIMITS, expertLinkOf, expertLinks, expertVideoUrl, legacyLinkColumns, parseExpertProjects } from './profile'

describe('expertLinkOf', () => {
    it.each([
        ['youtube.com/@acme', 'youtube'],
        ['https://youtu.be/4xhNC4LXwNw', 'youtube'],
        ['https://fr.linkedin.com/in/acme', 'linkedin'],
        ['https://x.com/acme', 'x'],
        ['https://twitter.com/acme', 'x'],
        ['https://www.instagram.com/acme', 'instagram'],
        ['https://www.tiktok.com/@acme', 'tiktok'],
        ['github.com/acme', 'github'],
        ['https://facebook.com/acme', 'facebook'],
        ['https://calendly.com/acme/intro', 'booking'],
        ['cal.com/acme', 'booking'],
        ['acme.test', 'website'],
        ['acme.test:8443/work', 'website'],
    ])('reads the platform of %s', (raw, kind) => {
        expect(expertLinkOf(raw)?.kind).toBe(kind)
    })

    it('does not take a lookalike for the platform', () => {
        expect(expertLinkOf('https://notgithub.com/acme')?.kind).toBe('website')
        expect(expertLinkOf('https://github.com.acme.test')?.kind).toBe('website')
    })

    it.each(['', '   ', 'acme', 'javascript:alert(1)', 'JavaScript:alert(1)//acme.test', 'data:text/html,hi', 'ftp://acme.test', 'mailto:me@acme.test', 'https://github.com@acme.test', 'http://localhost', `https://acme.test/${'a'.repeat(EXPERT_PROFILE_LIMITS.link)}`])(
        'refuses %s',
        raw => {
            expect(expertLinkOf(raw)).toBeNull()
        },
    )
})

describe('expertLinks', () => {
    const none = { xUrl: null, linkedinUrl: null, githubUrl: null, websiteUrl: null }

    it('reads the four older columns while the list is empty', () => {
        expect(expertLinks({ ...none, links: [], websiteUrl: 'https://acme.test', xUrl: 'https://x.com/acme' }).map(link => link.kind)).toEqual(['website', 'x'])
    })

    it('reads the list alone once there is one, without repeats nor bad entries', () => {
        expect(expertLinks({ ...none, links: ['https://acme.test', 'acme.test', 'javascript:alert(1)'], xUrl: 'https://x.com/acme' })).toEqual([{ href: 'https://acme.test/', host: 'acme.test', kind: 'website' }])
    })
})

describe('legacyLinkColumns', () => {
    it('keeps the first link of each platform', () => {
        expect(legacyLinkColumns(['https://acme.test', 'https://two.test', 'https://github.com/acme', 'https://youtube.com/@acme'])).toEqual({
            x_url: null,
            linkedin_url: null,
            github_url: 'https://github.com/acme',
            website_url: 'https://acme.test/',
        })
    })
})

describe('expertVideoUrl', () => {
    it.each(['https://www.youtube.com/watch?v=4xhNC4LXwNw', 'https://www.youtube.com/watch?app=desktop&v=4xhNC4LXwNw', 'youtu.be/4xhNC4LXwNw?si=abc', 'https://youtube.com/shorts/4xhNC4LXwNw', 'https://m.youtube.com/watch?v=4xhNC4LXwNw'])('reads %s', raw => {
        expect(expertVideoUrl(raw)).toBe('https://www.youtube.com/watch?v=4xhNC4LXwNw')
    })

    it.each(['https://vimeo.com/1234', 'https://youtube.com/@acme', 'https://acme.test/youtube.com/watch?v=4xhNC4LXwNw', 'https://www.youtube.com/watch?v="><script>', 'javascript:youtu.be/4xhNC4LXwNw'])('refuses %s', raw => {
        expect(expertVideoUrl(raw)).toBeNull()
    })
})

describe('parseExpertProjects', () => {
    const project = { id: 'p1', imageUrl: 'https://cdn.test/a.webp', title: 'Lead desk', line: '' }

    it('keeps what a project holds and drops the rest', () => {
        expect(parseExpertProjects([{ ...project, extra: true }, { ...project, imageUrl: 'javascript:alert(1)' }, null, 'x'])).toEqual([project])
    })

    it('reads nothing out of a value that is no list', () => {
        expect(parseExpertProjects(null)).toEqual([])
        expect(parseExpertProjects({ 0: project })).toEqual([])
    })
})
