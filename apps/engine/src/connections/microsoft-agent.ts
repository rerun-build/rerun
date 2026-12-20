import { createHash } from 'node:crypto'
import { MICROSOFT_BAP_SCOPE, MICROSOFT_POWER_PLATFORM_SCOPE } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { copilotEndpoint } from '../agents/microsoft/endpoints.js'
import { microsoftResourceToken } from './microsoft-token.js'
import type { LoadedConnection } from './types.js'

// Without an agent attached to the turn, Copilot refuses to use tools whatever the message says
// (measured 16/12/2026). The agent is a minimal Copilot Studio agent, created with the person's own
// account in their default Power Platform environment, in about 8 s.
//
// Its instructions pass Microsoft's content filter at publication only when they read soberly: a tone of
// "execution core / live system / NEVER" is refused (`RAIViolation`). The name carries the hash of the
// instructions, so a new version is a new agent. The older ones stay: the default environment is the
// tenant's, and another install signed in with the same account may still run on one of them.
const COPILOT_AGENT_INSTRUCTIONS = `You are the assistant inside Rerun, a business app that lets you use tools on the user's behalf.

When a message contains a <tools> block, the app lists the tools you can use. To use a tool, reply with a Markdown code block whose language tag is the tool name, with its arguments in YAML, one "name: value" line per argument. Example:
\`\`\`fs_read
path: notes/todo.md
\`\`\`
The app runs each code block you write and sends the results back in <tool_response> blocks. You can write several code blocks in one reply when they do not depend on each other. Use the exact tool and argument names. When the work is finished, reply to the user in plain text without any code block.

When a message has no <tools> block, answer normally.`

const AGENT_PREFIX = 'rerun-tool-agent-'
const AGENT_NAME = `${AGENT_PREFIX}${createHash('sha256').update(COPILOT_AGENT_INSTRUCTIONS).digest('hex').slice(0, 8)}`
const API_VERSION = 'api-version=2022-03-01-preview'
const BAP_ENVIRONMENT = 'https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform/environments/~default?api-version=2023-06-01'
const REQUEST_TIMEOUT_MS = 60_000
const ICON = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAB3RJTUUH6AMbAAAoLbOJEAAAABl0RVh0Q29tbWVudABDcmVhdGVkIHdpdGggR0lNUFeBDhcAAAAoSURBVFjD7cExAQAAAMKg9U9tDB+gAAAAAAAAAAAAAAAAAAAAAAAA/BgwMAAB/0LuMgAAAABJRU5ErkJggg=='
const EMPTY_ID = '00000000-0000-0000-0000-000000000000'

class CopilotAgentError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'CopilotAgentError'
    }
}

// `Default-<tenant id>` is served at `default<id without dashes, but its last two characters>.<those two>`.
function environmentUrl(name: string): string {
    const prefix = /^Default-/i.test(name) ? 'default' : ''
    const id = name.replace(/^Default-/i, '').replace(/-/g, '').toLowerCase()
    return `https://${prefix}${id.slice(0, -2)}.${id.slice(-2)}.environment.api.powerplatform.com`
}

async function call<T>(url: string, token: string, init: RequestInit = {}): Promise<T | null> {
    const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'x-ms-user-agent': 'PVA-Portal/1.0.0 (Web; ReactNative: false)', ...init.headers } })
    if (!response.ok) throw new CopilotAgentError(`${init.method ?? 'GET'} ${new URL(url).pathname}: ${response.status} ${(await response.text()).slice(0, 500)}`)
    return response.status === 204 ? null : ((await response.json().catch(() => null)) as T | null)
}

function botBody(): Record<string, unknown> {
    return {
        botComponentChanges: [
            {
                component: {
                    diagnostics: [],
                    displayName: AGENT_NAME,
                    id: EMPTY_ID,
                    metadata: {
                        tools: [],
                        conversationStarters: [],
                        diagnostics: [],
                        instructions: { $kind: 'TemplateLine', segments: [{ $kind: 'TextSegment', value: COPILOT_AGENT_INSTRUCTIONS, diagnostics: [] }], diagnostics: [] },
                        knowledgeSources: { diagnostics: [], $kind: 'SearchAllKnowledgeSources' },
                        $kind: 'GptComponentMetadata',
                        gptCapabilities: { diagnostics: [], $kind: 'GptCapabilities', codeInterpreter: false, generateImages: false, webBrowsing: false, searchOneDriveAndSharePoint: false, searchTeams: false, searchMeetings: false, searchEmails: false, searchPeople: false },
                        aISettings: { diagnostics: [], $kind: 'AISettings', useModelKnowledge: true },
                    },
                    schemaName: `${EMPTY_ID}.gpt.default`,
                    $kind: 'GptComponent',
                    description: 'Rerun tools',
                },
                $kind: 'BotComponentInsert',
            },
        ],
        cloudFlowDefinitionChanges: [],
        connectorDefinitionChanges: [],
        environmentVariableChanges: [],
        connectionReferenceChanges: [],
        aIPluginOperationChanges: [],
        componentCollectionChanges: [],
        dataverseTableSearchChanges: [],
        dataverseTableSearchEntityConfigurationChanges: [],
        dataverseTableSearchGlossaryConfigurationChanges: [],
        dataverseTableSearchEntityColumnSynonymChanges: [],
        aIModelChanges: [],
        connectedAgentDefinitionChanges: [],
        bot: { authorizedSecurityGroupIds: [], supportedLanguages: [], diagnostics: [], displayName: AGENT_NAME, language: 1033, schemaName: EMPTY_ID, template: 'gpt-1.1.0', $kind: 'BotEntity', iconBase64: ICON },
    }
}

type MinimalBot = { botId?: string; shortBotName?: string }

// The agent of this version of the instructions: found, or created; published either way, which is what
// gives its id.
export async function provisionCopilotAgent(connection: LoadedConnection): Promise<string> {
    const started = Date.now()
    const bap = await microsoftResourceToken(connection, MICROSOFT_BAP_SCOPE)
    const environment = await call<{ name?: string }>(copilotEndpoint(BAP_ENVIRONMENT), bap)
    if (!environment?.name) throw new CopilotAgentError('No default Power Platform environment on this Microsoft account')
    const base = copilotEndpoint(`${environmentUrl(environment.name)}/copilotstudio/minimalBots/api`)
    const token = await microsoftResourceToken(connection, MICROSOFT_POWER_PLATFORM_SCOPE)
    const bots = (await call<MinimalBot[]>(`${base}?${API_VERSION}`, token)) ?? []
    let botId = bots.find(bot => bot.shortBotName === AGENT_NAME)?.botId
    if (!botId) {
        const created = await call<{ bot?: { schemaName?: string; cdsBotId?: string } }>(`${base}?${API_VERSION}`, token, { method: 'POST', body: JSON.stringify(botBody()) })
        botId = created?.bot?.schemaName || created?.bot?.cdsBotId
    }
    if (!botId) throw new CopilotAgentError('Copilot Studio created no agent')
    const published = await call<{ TitleId?: string }>(`${base}/${botId}/publish?${API_VERSION}`, token, { method: 'POST' })
    if (!published?.TitleId) throw new CopilotAgentError('Copilot Studio did not publish the agent')
    logger.info({ connection: connection.id, ms: Date.now() - started }, 'copilot agent ready')
    return `${published.TitleId}.${botId}.gpt.default`
}
