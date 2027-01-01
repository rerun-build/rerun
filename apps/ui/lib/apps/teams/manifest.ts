import { strToU8, zipSync } from 'fflate'
import { trimSlash } from '@/lib/net/trim-slash'
import { TEAMS_OAUTH_PATH } from './setup'

// The Teams app of one coworker (https://learn.microsoft.com/microsoftteams/platform/resources/schema).
// Pure: the same coworker gives the same package, so a rename updates it in place.

// The first version that knows `supportsChannelFeatures`, without which Microsoft refuses an app made for teams.
const MANIFEST_VERSION = '1.25'

const SHORT_NAME_MAX = 30
const FULL_NAME_MAX = 100
const SHORT_DESCRIPTION_MAX = 80
const FULL_DESCRIPTION_MAX = 4000
const DEVELOPER_NAME_MAX = 32
const ACCENT_COLOR = '#2B2D35'

export type CoworkerTeamsApp = {
    connectionId: string
    botAppId: string
    name: string
    // What the coworker does, its description in Rerun. Empty for a coworker that has none.
    role: string | null
    brandName: string
    hubUrl: string
    // The pages the organization reads before it adds the app.
    links: { terms: string; privacy: string } | null
    // Counts the packages published for this coworker: Teams only takes a higher version.
    version: number
}

export function teamsPaths(hubUrl: string, connectionId: string) {
    return { messages: `${trimSlash(hubUrl)}/api/webhooks/teams/${connectionId}` }
}

export function teamsRedirectUri(hubUrl: string): string {
    return `${trimSlash(hubUrl)}${TEAMS_OAUTH_PATH}/callback`
}

function clip(text: string, max: number): string {
    const plain = text.replace(/\s+/g, ' ').trim()
    return plain.length <= max ? plain : `${plain.slice(0, max - 1).trimEnd()}…`
}

function fullDescription({ name, role, brandName }: CoworkerTeamsApp): string {
    return [
        `${name} is an AI coworker of your team, run by ${brandName}.${role ? ` ${clip(role, 600)}` : ''}`,
        `Write to ${name} in a chat, or mention ${name} in a channel: the work gets picked up and answered in the thread, and questions and approvals come with buttons.`,
        `In the channels it is added to, ${name} can read the messages, which is how it follows a thread it was called into.`,
    ]
        .join('\n\n')
        .slice(0, FULL_DESCRIPTION_MAX)
}

export function coworkerManifest(app: CoworkerTeamsApp) {
    const { host } = new URL(app.hubUrl)
    return {
        $schema: `https://developer.microsoft.com/json-schemas/teams/v${MANIFEST_VERSION}/MicrosoftTeams.schema.json`,
        manifestVersion: MANIFEST_VERSION,
        version: `1.0.${app.version}`,
        id: app.connectionId,
        developer: { name: clip(app.brandName, DEVELOPER_NAME_MAX), websiteUrl: app.hubUrl, privacyUrl: app.links?.privacy ?? app.hubUrl, termsOfUseUrl: app.links?.terms ?? app.hubUrl },
        name: { short: clip(app.name, SHORT_NAME_MAX), full: clip(`${app.name}, ${app.brandName}`, FULL_NAME_MAX) },
        description: { short: clip(app.role || `AI coworker of your team, run by ${app.brandName}.`, SHORT_DESCRIPTION_MAX), full: fullDescription(app) },
        icons: { color: 'color.png', outline: 'outline.png' },
        accentColor: ACCENT_COLOR,
        bots: [{ botId: app.botAppId, scopes: ['personal', 'team', 'groupChat'], supportsFiles: false, isNotificationOnly: false }],
        // Private and shared channels too, where someone adds the coworker to the channel itself.
        supportsChannelFeatures: 'tier1',
        validDomains: [host],
        webApplicationInfo: { id: app.botAppId, resource: app.hubUrl },
        authorization: { permissions: { resourceSpecific: [{ name: 'ChannelMessage.Read.Group', type: 'Application' }] } },
    }
}

type PackageIcons = { color: Uint8Array; outline: Uint8Array }

export function coworkerPackage(app: CoworkerTeamsApp, icons: PackageIcons): Uint8Array {
    return zipSync({ 'manifest.json': strToU8(JSON.stringify(coworkerManifest(app))), 'color.png': icons.color, 'outline.png': icons.outline })
}
