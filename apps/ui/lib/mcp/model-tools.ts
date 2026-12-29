import { MAX_BOX_BACKUPS, MAX_MODEL_ROUTES, MAX_ROUTE_EXAMPLES, REASONING_EFFORTS } from '@rerun/contracts'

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
            'The AI connections of the workspace, which is what every coworker runs on: the subscriptions (Claude, ChatGPT, Grok, Google AI, OpenCode) and API keys plugged into it, plus the keyless Rerun one. For each: its `id`, the name the user gave it (often the account email), its provider, the models it serves, whether it is signed in, and whether it holds the workspace default. `default` is the connection and model every coworker that picked nothing runs on. `backups` is the workspace chain: the models a run moves to, in order, once its subscription hits its usage limit or its model fails, for every coworker without a chain of its own, then the Rerun credit when `creditLastResort` is on. `routing` is Smart routing: whether it is switched on, and its routes, each a kind of first message (`description`) with the connection and model its conversations run on (null: the coworker\'s own model, else the workspace default). Read this before changing what a coworker runs on, and whenever the user names a subscription or an account: the id is the only way to tell two accounts of the same provider apart. Connections are added and removed by the user, in AI providers.',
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
        name: 'set_model_routes',
        description:
            "Write the workspace's Smart routing routes: each one is a kind of conversation, told apart by its first message, with the model it runs on. A coworker on Smart routing reads the first message of each conversation and takes the route it fits, or its own model when none does. Admins only. The whole list is written at once, in order: pass it complete, every saved route you keep with its `id`, a new one without. Never call it to read the routes: list_ai_connections does, and it comes first, for the routes saved and the connections. A saved route left out is deleted, which needs `confirm: true` once the user asked for it. The response carries `routing`, the list as saved: report that one. Then enable_smart_routing_for_all puts the coworkers on it. With `box`, it writes that Box's own routes instead, which its coworkers pick from before the workspace's.",
        inputSchema: {
            type: 'object',
            properties: {
                routes: {
                    type: ['array', 'null'],
                    description: `Up to ${MAX_MODEL_ROUTES} routes. Null, with \`box\`, sends that Box back to the workspace's routes.`,
                    items: {
                        type: 'object',
                        properties: {
                            id: { type: 'string', description: 'The id of a saved route, from list_ai_connections, to change it. Left out, the route is new.' },
                            name: { type: 'string', description: 'A short name, up to 60 characters, its own in the list ("Code", "Quick answers").' },
                            description: { type: 'string', description: 'Completes "The first message…", up to 400 characters: "asks to write or fix code". A route without one is never picked.' },
                            examples: { type: 'array', items: { type: 'string' }, description: `Up to ${MAX_ROUTE_EXAMPLES} first messages that fit it, up to 200 characters each. Left out, a saved route keeps its own.` },
                            connectionId: { type: ['string', 'null'], description: 'The connection its conversations run on, from list_ai_connections. Null, with model null, runs them on the coworker\'s own model, else the workspace default.' },
                            model: { type: ['string', 'null'], description: 'A model that connection serves.' },
                            effort: { type: ['string', 'null'], description: `How long the model thinks: ${REASONING_EFFORTS.join(' | ')}, among the levels that model takes. Without a model of its own, any level: each run brings it down to what the fallback model takes. Left out, a route that keeps its model, or has none, keeps its level.` },
                        },
                        required: ['name', 'description'],
                    },
                },
                enabled: { type: 'boolean', description: 'Smart routing switched on for the workspace. Left out, it stays as it is.' },
                box: { type: 'string', description: 'The id or the name of a Box, for its own routes. A Box with none follows the workspace\'s.' },
                confirm: { type: 'boolean', description: 'true when the call deletes saved routes the user asked to delete. Without it, such a call is refused and changes nothing.' },
            },
            required: ['routes'],
        },
    },
    {
        name: 'enable_smart_routing_for_all',
        description:
            "Put every coworker of the workspace on Smart routing at once: each conversation then picks its model from its first message, among the workspace's routes. Each coworker keeps its model, which becomes the fallback of the conversations no route fits, and its own routes if it has some. Admins only. The workspace needs Smart routing switched on with at least one route: set_model_routes does both. A coworker leaves Smart routing again when update_agent gives it a model. The response says how many were `switched`, how many were `alreadyOn`, and names the ones that `failed`.",
        inputSchema: { type: 'object', properties: {} },
    },
] as const
