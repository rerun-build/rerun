import { FOREMAN_AGENT_ID } from '@rerun/contracts'

// The Chief of Staff holds apps too, under its fixed id.
const CONNECTOR_HOLDER_ID = {
    type: 'string',
    description: `A coworker's id, or "${FOREMAN_AGENT_ID}" for the Chief of Staff, whose apps live in the workspace's Vault and are changed by an admin.`,
} as const

export const CONNECTOR_TOOL_DEFS = [
    {
        name: 'search_connectors',
        description:
            'Semantic search over the Rerun app library (Stripe, Gmail, Notion, Slack, …) — the ready-made integrations a coworker can be given. Describe the capability in natural language ("send emails", "read a CRM") and use the returned slug with attach_connector. `setup` tells you what declaring it will actually leave behind: "active" (works straight away), "needs_auth" (waiting for a sign-in) or "needs_config" (waiting for a credential, or for the owner to pick between several ways to connect). This search returns the best matches only — use list_connectors when you need to know whether something exists at all.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'Natural-language description of the capability needed.' },
                category: { type: 'string', description: 'Optional category filter.' },
            },
        },
    },
    {
        name: 'list_connectors',
        description: 'Walk the whole app library page by page, in a stable order. Use it to prove an app is absent, which a semantic search can never do, or to see what a category holds. Returns `total` so you know when you are done.',
        inputSchema: {
            type: 'object',
            properties: {
                category: { type: 'string', description: 'Optional category filter.' },
                limit: { type: 'number', description: 'Default 60, max 200.' },
                offset: { type: 'number', description: 'Default 0.' },
            },
        },
    },
    {
        name: 'list_agent_connectors',
        description:
            'List the apps declared on a coworker with their status: "active" (ready to use), "needs_config" (waiting for credentials) or "needs_auth" (waiting for a sign-in). An app can be connected several times, one account each: every row carries its `key` (the bare slug for the first account, `slug@id` for the others) and the `label` that tells the accounts apart.',
        inputSchema: {
            type: 'object',
            properties: { agentId: CONNECTOR_HOLDER_ID },
            required: ['agentId'],
        },
    },
    {
        name: 'attach_connector',
        description:
            'Declare an app on a coworker. When the app needs no credentials and no sign-in it is installed right away; otherwise it is recorded as pending and the account owner finishes the connection from the Rerun app, where the sign-in and the credential form live. The returned `status` is the truth, whatever the catalog suggested, and `key` names the account it declared. NEVER ask anyone for an API key, a password or a token: this tool takes no secret, by design. Declaring an app on a coworker that will become a template is exactly the intended use — the person installing the template connects their own account.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: CONNECTOR_HOLDER_ID,
                slug: { type: 'string', description: 'Catalog slug, from search_connectors.' },
                newInstance: { type: 'boolean', description: 'Add another account of the app next to the ones the coworker holds; ignored for an app with nothing to connect, and for a paid app, whose accounts are added with attach_vault_entry.' },
            },
            required: ['agentId', 'slug'],
        },
    },
    {
        name: 'detach_connector',
        description: 'Remove an app account from an agent: its tools, its credentials and the skill it installed. Pass the `key` from list_agent_connectors to target one account of an app connected several times. Requires confirm: true.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: CONNECTOR_HOLDER_ID,
                key: { type: 'string', description: 'Account key from list_agent_connectors, e.g. gmail@k3x9ab.' },
                slug: { type: 'string', description: 'Catalog slug, removes the first account of the app.' },
                confirm: { type: 'boolean' },
            },
            required: ['agentId', 'confirm'],
        },
    },
] as const
