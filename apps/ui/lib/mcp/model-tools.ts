import { MAX_BOX_BACKUPS } from '@rerun/contracts'

const BACKUP_PAIR = { type: 'object', properties: { connectionId: { type: 'string' }, model: { type: 'string' } }, required: ['connectionId', 'model'] } as const

// The `backups` field of update_agent: a coworker's own chain, next to the workspace one set_backup_models writes.
export const COWORKER_BACKUPS_PROPERTY = {
    backups: {
        type: ['array', 'null'],
        description: `Its own backup models: where its runs go, in this order, once the subscription they run on hits its usage limit or their model fails (rate limit, server error, timeout), instead of the workspace chain. Up to ${MAX_BOX_BACKUPS} { connectionId, model } pairs from list_ai_connections, never the Rerun one; its own model is not worth listing. [] gives it no backup of its own; null makes it follow the workspace chain again. The Rerun credit stays the workspace's last resort either way. The response carries \`backups\`, the chain it now follows.`,
        items: BACKUP_PAIR,
    },
} as const

// What the coworkers of the workspace run on, and where their runs go once a subscription is out.
// Same audience and same rule as account-tools.ts: these descriptions are the only documentation the
// calling model gets.
export const MODEL_TOOL_DEFS = [
    {
        name: 'list_ai_connections',
        description:
            'The AI connections of the workspace, which is what every coworker runs on: the subscriptions (Claude, ChatGPT, Grok, Google AI, OpenCode) and API keys plugged into it, plus the keyless Rerun one. For each: its `id`, the name the user gave it (often the account email), its provider, the models it serves, whether it is signed in, and whether it holds the workspace default. `default` is the connection and model every coworker that picked nothing runs on. `backups` is the workspace chain: the models a run moves to, in order, once its subscription hits its usage limit or its model fails, for every coworker without a chain of its own, then the Rerun credit when `creditLastResort` is on. Read this before changing what a coworker runs on, and whenever the user names a subscription or an account: the id is the only way to tell two accounts of the same provider apart. Connections are added and removed by the user, in AI providers.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'set_default_model',
        description:
            'Set the workspace default: the AI connection and model every coworker that picked no model of its own runs on, along with their scheduled tasks and triggers. It moves all of them at once, and with them which account is billed, so say which coworkers follow the default before calling it when the user asked about a few of them only. A coworker pinned to a model of its own is not touched: pass model null to update_agent to put it back on the default. The pair is checked the same way as on update_agent.',
        inputSchema: {
            type: 'object',
            properties: {
                connectionId: { type: 'string', description: 'The id of the connection, from list_ai_connections.' },
                model: { type: 'string', description: 'A model that connection serves.' },
            },
            required: ['connectionId', 'model'],
        },
    },
    {
        name: 'set_backup_models',
        description:
            'Set the workspace chain of backup models: where a run goes, in this order, once the subscription it runs on hits its usage limit or its model fails, for every coworker that has no chain of its own (get_agent says which do; update_agent with `backups` gives one its own). Admins only. The whole list is written at once, so pass it complete, in the new order. Read list_ai_connections first.',
        inputSchema: {
            type: 'object',
            properties: {
                backups: {
                    type: 'array',
                    description: `Up to ${MAX_BOX_BACKUPS} { connectionId, model } pairs from list_ai_connections, never the Rerun one. [] leaves the workspace without backups.`,
                    items: BACKUP_PAIR,
                },
                creditLastResort: { type: 'boolean', description: 'Whether the Rerun credit is spent once every backup is out. Left out, it stays as it is.' },
            },
            required: ['backups'],
        },
    },
    {
        name: 'enable_smart_routing_for_all',
        description:
            "Put every coworker of the workspace on Smart routing at once: each conversation then picks its model from its first message, among the workspace's routes. Each coworker keeps its model, which becomes the fallback of the conversations no route fits, and its own routes if it has some. Admins only. The workspace needs Smart routing switched on with at least one route: when it is refused for that, tell the user and open ai_providers, where the routes are set. A coworker leaves Smart routing again when update_agent gives it a model. The response says how many were `switched`, how many were `alreadyOn`, and names the ones that `failed`.",
        inputSchema: { type: 'object', properties: {} },
    },
] as const
