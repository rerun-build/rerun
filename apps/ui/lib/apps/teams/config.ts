// The Microsoft side Rerun runs coworkers from: one Entra app of its own that signs the customer's Teams
// admin in, and that creates one bot per coworker in its Azure subscription. An install without them does
// not offer Teams.

type TeamsConfig = { clientId: string; clientSecret: string; tenantId: string; subscriptionId: string; resourceGroup: string }

function teamsConfig(): TeamsConfig | null {
    const clientId = process.env.RERUN_TEAMS_CLIENT_ID
    const clientSecret = process.env.RERUN_TEAMS_CLIENT_SECRET
    const tenantId = process.env.RERUN_TEAMS_TENANT_ID
    const subscriptionId = process.env.RERUN_TEAMS_SUBSCRIPTION_ID
    const resourceGroup = process.env.RERUN_TEAMS_RESOURCE_GROUP
    return clientId && clientSecret && tenantId && subscriptionId && resourceGroup ? { clientId, clientSecret, tenantId, subscriptionId, resourceGroup } : null
}

export function isTeamsConfigured(): boolean {
    return teamsConfig() !== null
}

export function requiredTeamsConfig(): TeamsConfig {
    const config = teamsConfig()
    if (!config) throw new Error('Microsoft Teams is not configured on this server')
    return config
}

const MICROSOFT = {
    login: 'https://login.microsoftonline.com',
    graph: 'https://graph.microsoft.com',
    arm: 'https://management.azure.com',
    botLogin: 'https://login.botframework.com',
} as const

type MicrosoftService = keyof typeof MICROSOFT

// RERUN_TEAMS_MICROSOFT_URL sends every call to one stand-in, for the tests of the app without a tenant.
export function microsoftUrl(service: MicrosoftService): string {
    const standIn = process.env.RERUN_TEAMS_MICROSOFT_URL
    return standIn ? `${standIn}/${service}` : MICROSOFT[service]
}
