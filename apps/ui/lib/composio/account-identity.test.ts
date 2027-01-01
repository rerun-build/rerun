import { describe, expect, it } from 'vitest'

import { accountIdentityRequest } from './account-identity'

const nameFrom = (toolkit: string, data: unknown) => accountIdentityRequest(toolkit)?.nameOf(data)

describe('accountIdentityRequest', () => {
    it('reads each app its own way', () => {
        expect(nameFrom('youtube', { kind: 'youtube#channelListResponse', items: [{ id: 'UC1', snippet: { title: 'Northwind Gaming', customUrl: '@northwindgaming' } }] })).toBe('Northwind Gaming')
        expect(nameFrom('instagram', { username: 'northwind.studio', id: '17841400000' })).toBe('@northwind.studio')
        expect(nameFrom('threads', { username: 'northwind.studio', id: '24800000000' })).toBe('@northwind.studio')
        expect(nameFrom('outlook', { mail: 'mgandhi@northwind.example', userPrincipalName: 'mgandhi@northwind.onmicrosoft.com' })).toBe('mgandhi@northwind.example')
        expect(nameFrom('one_drive', { mail: null, userPrincipalName: 'mgandhi@outlook.com' })).toBe('mgandhi@outlook.com')
        expect(nameFrom('linkedin', { sub: 'abc', name: 'Mohandas Gandhi', email: 'mgandhi@example.com' })).toBe('mgandhi@example.com')
        expect(nameFrom('reddit', { name: 'northwind_bot', id: 't2_1' })).toBe('u/northwind_bot')
        expect(nameFrom('canva', { profile: { display_name: 'Northwind Design' } })).toBe('Northwind Design')
        expect(nameFrom('zoom', { id: 'z1', email: 'mgandhi@example.com', display_name: 'Mohandas' })).toBe('mgandhi@example.com')
        expect(nameFrom('strava', { id: 1, firstname: 'Mohandas', lastname: 'Gandhi' })).toBe('Mohandas Gandhi')
        expect(nameFrom('box', { type: 'user', login: 'mgandhi@example.com', name: 'Mohandas Gandhi' })).toBe('mgandhi@example.com')
    })

    it('says nothing when the answer does not name the account', () => {
        expect(nameFrom('youtube', { items: [] })).toBeUndefined()
        expect(nameFrom('instagram', { error: { message: 'Invalid OAuth access token' } })).toBeUndefined()
        expect(nameFrom('instagram', { username: '  ' })).toBeUndefined()
        expect(nameFrom('threads', { error: { message: 'Invalid OAuth access token' } })).toBeUndefined()
        expect(nameFrom('strava', { id: 1 })).toBeUndefined()
        expect(nameFrom('canva', null)).toBeUndefined()
    })

    it('only ever asks the host of the app the token belongs to', () => {
        const hosts = Object.fromEntries(['youtube', 'instagram', 'threads', 'outlook', 'microsoft_teams', 'linkedin', 'reddit', 'canva', 'zoom', 'strava', 'box'].map(toolkit => [toolkit, new URL(accountIdentityRequest(toolkit)!.url).host]))
        expect(hosts).toEqual({
            youtube: 'www.googleapis.com',
            instagram: 'graph.instagram.com',
            threads: 'graph.threads.com',
            outlook: 'graph.microsoft.com',
            microsoft_teams: 'graph.microsoft.com',
            linkedin: 'api.linkedin.com',
            reddit: 'oauth.reddit.com',
            canva: 'api.canva.com',
            zoom: 'api.zoom.us',
            strava: 'www.strava.com',
            box: 'api.box.com',
        })
    })

    it('has no request for an app that cannot say, nor for a name of the object prototype', () => {
        expect(accountIdentityRequest('quickbooks')).toBeUndefined()
        expect(accountIdentityRequest('gmail')).toBeUndefined()
        expect(accountIdentityRequest('constructor')).toBeUndefined()
    })
})
