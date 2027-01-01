import { isRecord } from '@rerun/contracts'

// Who an account is, asked of the app it signed in to: the name that tells it apart from another
// account of the same app (RER-1666). Keyed by toolkit, so a token only ever goes to its own provider.
// Composio itself says nothing of the account: no email, no id token on the connected account.
export type AccountIdentityRequest = { url: string; nameOf: (data: unknown) => string | undefined }

function field(data: unknown, ...path: Array<string | number>): string | undefined {
    let value = data
    for (const step of path) {
        if (typeof step === 'number') value = Array.isArray(value) ? value[step] : undefined
        else value = isRecord(value) ? value[step] : undefined
    }
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

const prefixed = (prefix: string, name: string | undefined) => (name ? `${prefix}${name}` : undefined)

const MICROSOFT_ME: AccountIdentityRequest = {
    url: 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',
    nameOf: data => field(data, 'mail') ?? field(data, 'userPrincipalName'),
}

const ACCOUNT_IDENTITY: Record<string, AccountIdentityRequest> = {
    // A Google account can hold several channels: its email would name them all alike.
    youtube: { url: 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', nameOf: data => field(data, 'items', 0, 'snippet', 'title') },
    instagram: { url: 'https://graph.instagram.com/me?fields=username', nameOf: data => prefixed('@', field(data, 'username')) },
    threads: { url: 'https://graph.threads.com/v1.0/me?fields=username', nameOf: data => prefixed('@', field(data, 'username')) },
    outlook: MICROSOFT_ME,
    microsoft_teams: MICROSOFT_ME,
    one_drive: MICROSOFT_ME,
    share_point: MICROSOFT_ME,
    excel: MICROSOFT_ME,
    linkedin: { url: 'https://api.linkedin.com/v2/userinfo', nameOf: data => field(data, 'email') ?? field(data, 'name') },
    reddit: { url: 'https://oauth.reddit.com/api/v1/me', nameOf: data => prefixed('u/', field(data, 'name')) },
    canva: { url: 'https://api.canva.com/rest/v1/users/me/profile', nameOf: data => field(data, 'profile', 'display_name') },
    zoom: { url: 'https://api.zoom.us/v2/users/me', nameOf: data => field(data, 'email') ?? field(data, 'display_name') },
    strava: { url: 'https://www.strava.com/api/v3/athlete', nameOf: data => [field(data, 'firstname'), field(data, 'lastname')].filter(Boolean).join(' ') || undefined },
    box: { url: 'https://api.box.com/2.0/users/me', nameOf: data => field(data, 'login') ?? field(data, 'name') },
}

export function accountIdentityRequest(toolkit: string): AccountIdentityRequest | undefined {
    return Object.hasOwn(ACCOUNT_IDENTITY, toolkit) ? ACCOUNT_IDENTITY[toolkit] : undefined
}
