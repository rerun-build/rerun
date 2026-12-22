import { z } from 'zod'

// A Microsoft 365 Copilot licence runs through the chat of Microsoft 365's own web app (its "chathub"
// on substrate.office.com), signed in as that app: the person's work account, two-step included. There
// is no API a third party may use for it with tools: decided on 16/12/2026 (RER-1284), knowing Microsoft
// may suspend such use. Fixed here, never read off a discovery document or a response.
export const MICROSOFT_OAUTH_CLIENT_ID = 'c0ab8ce9-e9a0-42e7-b064-33d422df41f1'
export const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com/common'
// The chat client (above) takes no device code (`AADSTS7000218`), so the sign-in runs with Microsoft
// Office, which does: the person types a code on `login.microsoft.com/device` in their own browser,
// two-step included. Office is of the same family as the chat client (FOCI, `foci=1`), so the refresh
// token it hands out redeems for the chat scopes against the chat client. Verified 18/12/2026 (RER-1284).
export const MICROSOFT_DEVICE_CLIENT_ID = 'd3590ed6-52b3-4102-aeff-aad2292ab01c'
// Copilot only serves work and school accounts (`AADSTS9002332` for a personal one). On `common`, Microsoft
// sends a personal account into a sign-in of login.live.com that breaks on a page of Word; on
// `organizations` that account comes back to Entra, which only lets work and school accounts in (RER-1588).
export const MICROSOFT_DEVICE_AUTHORITY = 'https://login.microsoftonline.com/organizations'
export const MICROSOFT_DEVICE_SCOPES = 'openid profile offline_access'
export const MICROSOFT_COPILOT_SCOPES = 'https://substrate.office.com/sydney/M365Chat.Read https://substrate.office.com/sydney/sydney.readwrite openid profile offline_access'
// The same refresh token opens Power Platform, where the Copilot Studio agent that carries Rerun's tool
// protocol is created with the person's own account.
export const MICROSOFT_BAP_SCOPE = 'https://api.bap.microsoft.com/.default'
export const MICROSOFT_POWER_PLATFORM_SCOPE = 'https://api.powerplatform.com/.default'

// Copilot names its models after a "tone"; Rerun writes them `copilot/<id>` so a model of the licence
// never reads as the same model reached with an OpenAI key.
export const COPILOT_MODEL_PREFIX = 'copilot/'

// Read on a paid licence (16/12/2026). Claude depends on a setting of the tenant: a model the account
// does not serve answers `LlmDependencyForbidden`, and the account's own list decides (`cliModels`).
export const COPILOT_TONES: Readonly<Record<string, string>> = {
    [`${COPILOT_MODEL_PREFIX}gpt-5.6-think`]: 'Gpt_5_6_Reasoning',
    [`${COPILOT_MODEL_PREFIX}auto`]: 'magic',
    [`${COPILOT_MODEL_PREFIX}gpt-5.5`]: 'Gpt_5_5_Chat',
    [`${COPILOT_MODEL_PREFIX}gpt-5.5-think`]: 'Gpt_5_5_Reasoning',
    [`${COPILOT_MODEL_PREFIX}gpt-6.2`]: 'Gpt_62_Chat',
    [`${COPILOT_MODEL_PREFIX}claude-sonnet-5`]: 'Claude_Sonnet_5',
    [`${COPILOT_MODEL_PREFIX}claude-opus`]: 'Claude_Opus',
}

// GPT-5.6 Think: the best trade between following the tool protocol and speed measured (turns of 4 to 25 s).
export const COPILOT_DEFAULT_MODEL = `${COPILOT_MODEL_PREFIX}gpt-5.6-think`

export function copilotTone(model: string): string {
    return COPILOT_TONES[model] ?? COPILOT_TONES[COPILOT_DEFAULT_MODEL]!
}

// The licence of a paid seat (Copilot Business or Enterprise), as the web app sends it.
export const COPILOT_SCENARIO = 'OfficeWebPaidCopilot'
export const COPILOT_LICENSE_TYPE = 'Premium'

// The person types `userCode` on `verificationUrl` (`login.microsoft.com/device`) in their own browser;
// the box polls Microsoft for the approval and makes the connection. `ticket` seals the box's sign-in
// session to the person who started it; `pollIntervalMs` is how often the screen reads where it stands;
// `expiresAt` (ms) is when the box lets the sign-in go.
export const microsoftSignInStartSchema = z.object({ ticket: z.string(), userCode: z.string(), verificationUrl: z.string(), pollIntervalMs: z.number(), expiresAt: z.number() })
export type MicrosoftSignInStart = z.infer<typeof microsoftSignInStartSchema>

// `connectionId`: a connection signed in again, rather than a new one.
export const microsoftSignInStartInputSchema = z.object({ connectionId: z.string().optional() })
export type MicrosoftSignInStartInput = z.infer<typeof microsoftSignInStartInputSchema>

// Where a sign-in stands: waiting for the person, the code caught and being turned into a connection,
// done, or failed with the code of `errors` the screen reads.
export const microsoftSignInStatusSchema = z.object({
    state: z.enum(['waiting', 'connecting', 'connected', 'failed']),
    connectionId: z.string().nullable().default(null),
    error: z.string().nullable().default(null),
})
export type MicrosoftSignInStatus = z.infer<typeof microsoftSignInStatusSchema>

// `{ ticket }`: the screen reads where the box's sign-in stands, until it is connected or failed.
export const microsoftSignInPollInputSchema = z.object({ ticket: z.string() })
export type MicrosoftSignInPollInput = z.infer<typeof microsoftSignInPollInputSchema>
