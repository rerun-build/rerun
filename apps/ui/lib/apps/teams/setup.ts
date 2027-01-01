// The addresses the sign-in of an organization's Microsoft 365 goes through, and how it can end.
// Read by the browser: nothing here reaches the server's environment.

export const TEAMS_CONNECT_PATH = '/teams-connect'
export const TEAMS_OAUTH_PATH = '/api/apps/teams/oauth'
export const TEAMS_SIGN_IN_PATH = `${TEAMS_OAUTH_PATH}/start`

export const teamsConnectUrl = (hubUrl: string, invite: string): string => `${hubUrl}${TEAMS_CONNECT_PATH}?invite=${encodeURIComponent(invite)}`
export const teamsSignInUrl = (hubUrl: string, invite: string): string => `${hubUrl}${TEAMS_SIGN_IN_PATH}?invite=${encodeURIComponent(invite)}`

export const TEAMS_SIGN_IN_FAILURES = ['expired', 'notAllowed', 'otherOrganization', 'failed'] as const
export type TeamsSignInFailure = (typeof TEAMS_SIGN_IN_FAILURES)[number]
export type TeamsSignInResult = 'connected' | TeamsSignInFailure
