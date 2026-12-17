import type { SignInOrigin } from '@/app/api/_services/ai-connection.service'
import { ConnectionInputError } from '@/app/api/_services/connection-input-error'
import { engineRefusal } from '@/lib/engine/client'
import { AZURE_DEPLOYMENT_MISSING, AZURE_KEY_REFUSED, azureEndpointOf } from '@rerun/contracts'

// An Azure resource is reached at the one address its key belongs to, whichever of the portal's three
// the person pasted; an address that is not Azure's is refused before the key goes anywhere.
// The Microsoft sign-in hands over the address Azure itself gave the resource it made.
export function withAzureEndpoint<Input extends { baseUrl?: string }>(provider: string, params: Input, { signedIn }: SignInOrigin = {}): Input {
    if (provider !== 'azure' || params.baseUrl === undefined || signedIn) return params
    const endpoint = azureEndpointOf(params.baseUrl)
    if (!endpoint) throw new ConnectionInputError('azureEndpointInvalid')
    return { ...params, baseUrl: endpoint }
}

// What the machine's probe of the deployments answered, in the person's words: the key Azure turned
// away, or a deployment the resource does not have.
export function azureProbeRefusal(err: unknown): ConnectionInputError | null {
    const refusal = engineRefusal(err)
    if (!refusal) return null
    if (refusal.startsWith(AZURE_KEY_REFUSED)) return new ConnectionInputError('azureKeyRefused')
    if (refusal.startsWith(AZURE_DEPLOYMENT_MISSING)) return new ConnectionInputError('azureDeploymentMissing', { deployment: /`([^`]+)`/.exec(refusal)?.[1] ?? '' })
    return null
}
