import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { COLOR_ICON, OUTLINE_ICON } from './icons'
import { coworkerManifest, coworkerPackage, teamsPaths, type CoworkerTeamsApp } from './manifest'

const app: CoworkerTeamsApp = { connectionId: '0b6c1f8e-1111-4222-8333-444455556666', botAppId: 'bot-lea', name: 'Léa', role: 'Sales assistant.', brandName: 'Nordlys', hubUrl: 'https://nordlys.teamhq.test', links: null, version: 3 }

describe('coworkerManifest', () => {
    it('is the coworker, under its name, wherever someone writes to it', () => {
        const manifest = coworkerManifest(app)
        expect(manifest).toMatchObject({ id: app.connectionId, version: '1.0.3', name: { short: 'Léa', full: 'Léa, Nordlys' }, bots: [{ botId: 'bot-lea', scopes: ['personal', 'team', 'groupChat'] }] })
        expect(manifest.authorization.permissions.resourceSpecific).toEqual([{ name: 'ChannelMessage.Read.Group', type: 'Application' }])
    })

    it('says it works in every kind of channel, which Microsoft asks of an app made for teams', () => {
        expect(coworkerManifest(app)).toMatchObject({ manifestVersion: '1.25', supportsChannelFeatures: 'tier1' })
    })

    it('names the brand of the workspace and never another one', () => {
        expect(JSON.stringify(coworkerManifest(app))).not.toMatch(/rerun/i)
    })

    it('stays within what Teams takes', () => {
        const long = coworkerManifest({ ...app, name: 'A very long coworker name that Teams would refuse as it is', role: 'x'.repeat(5000), brandName: 'B'.repeat(200) })
        expect(long.name.short.length).toBeLessThanOrEqual(30)
        expect(long.name.full.length).toBeLessThanOrEqual(100)
        expect(long.description.short.length).toBeLessThanOrEqual(80)
        expect(long.description.full.length).toBeLessThanOrEqual(4000)
        expect(long.developer.name.length).toBeLessThanOrEqual(32)
    })
})

describe('coworkerPackage', () => {
    it('zips the manifest with its two icons', () => {
        const files = unzipSync(coworkerPackage(app, { color: COLOR_ICON, outline: OUTLINE_ICON }))
        expect(Object.keys(files).sort()).toEqual(['color.png', 'manifest.json', 'outline.png'])
        expect(JSON.parse(strFromU8(files['manifest.json'])).id).toBe(app.connectionId)
    })
})

it('sends a coworker’s messages to its own webhook', () => {
    expect(teamsPaths('https://nordlys.teamhq.test/', 'c1').messages).toBe('https://nordlys.teamhq.test/api/webhooks/teams/c1')
})
