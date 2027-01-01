import { microsoftCall, unlessGone } from './client'
import { microsoftUrl } from './config'

// The app catalogue of the customer's organization, where each coworker is an app of its own. Microsoft
// only lets a signed-in Teams admin publish there.

const appsUrl = (rest = '') => `${microsoftUrl('graph')}/v1.0/appCatalogs/teamsApps${rest}`

export async function publishApp(token: string, zip: Uint8Array): Promise<string> {
    return (await microsoftCall<{ id: string }>({ method: 'POST', url: appsUrl(), token, zip })).id
}

// The package carries a higher version than the one it replaces.
export async function updateApp(token: string, catalogAppId: string, zip: Uint8Array): Promise<void> {
    await microsoftCall({ method: 'POST', url: appsUrl(`/${catalogAppId}/appDefinitions`), token, zip })
}

export async function unpublishApp(token: string, catalogAppId: string): Promise<void> {
    await microsoftCall({ method: 'DELETE', url: appsUrl(`/${catalogAppId}`), token }).catch(unlessGone)
}
