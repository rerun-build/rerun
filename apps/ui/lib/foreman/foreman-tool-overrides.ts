import { REASONING_EFFORTS } from '@rerun/contracts'

import type { ForemanToolDef } from './tool-defs'

// The heaviest account tools, as the Chief of Staff is handed them: the same names, fields, types and
// enums as the account MCP server and the organizations API, with descriptions cut to what it does not
// already read in its charter. Those other surfaces keep theirs: their clients read nothing else.
// A description here is a whole replacement; a field path (`setup.prompt`) names a nested property.

type Override = { description: string; fields: Record<string, string> }

const EXPLICITLY_ASKED_TOOLS = 'Capability families to switch, only when the user explicitly asks: the user said "no browser", pass {"browser": false}.'
const EXPLICITLY_ASKED_SELF = 'Only when the user explicitly asks to switch allowSoulEdit or allowToolInstall.'

const MODEL_PIN_FIELDS: Record<string, string> = {
    connectionId: 'The AI connection to run on, by its id from list_ai_connections.',
    provider: 'rerun | anthropic | claude | codex | grok | openai | google | openrouter | opencode | custom: instead of connectionId, only while the workspace has one connection of that provider.',
    model: 'A model the connection serves, as list_ai_connections spells it. Left out at creation, or null, it follows the workspace default.',
    effort: `How long it thinks: ${REASONING_EFFORTS.join(' | ')}, among the ones the model takes; null for the provider default. Report runsOn.effort.`,
}

const SETUP_FIELDS: Record<string, string> = {
    setup: 'The guided setup a copy runs for whoever installs it (share link, template): required false works as it is, true runs prompt on its own. Also marks this coworker set up.',
    'setup.prompt': 'To the coworker: what to check, ask with ask_user and test. Required when required is true.',
}

const VERBOSITY = 'minimal | concise | normal (default) | detailed: how long its answers are, never how much it works.'
const IMAGE_ID = "Only under an organization's own brand: the id of an image of its library."

const OVERRIDES: Readonly<Record<string, Override>> = {
    create_agent: {
        description:
            'Create a coworker. soul, its system prompt in markdown, is the field that matters most: write it properly. Its model and effort can be set in the same call. Leave tools and selfImprovement out: a new coworker gets every capability.',
        fields: {
            connectors: 'Catalog slugs to declare on it (see attach_connector).',
            ...MODEL_PIN_FIELDS,
            verbosity: VERBOSITY,
            tools: EXPLICITLY_ASKED_TOOLS,
            selfImprovement: EXPLICITLY_ASKED_SELF,
            imageId: IMAGE_ID,
            ...SETUP_FIELDS,
        },
    },
    update_agent: {
        description:
            'Update a coworker: only the fields you pass change. To change what it runs on, read list_ai_connections, pass connectionId with model, and report the runsOn of the answer. Never change tools or selfImprovement unless the user explicitly asked. Its look is update_agent_look.',
        fields: {
            active: 'false switches it off (runs stop, routines pause, everything kept), true back on (needs a free slot), only when asked. To stop a run: cancel_run.',
            spaceId: 'Move it to this Box; it keeps its files, handle, skills and history.',
            name: 'New display name: the handle and every @mention follow.',
            handle: 'A call key other than the one derived from the name.',
            soul: 'Full replacement of its prompt, in markdown, never empty.',
            ...MODEL_PIN_FIELDS,
            backups: 'Its own backup models, { connectionId, model } pairs from list_ai_connections, used in order once its subscription hits its limit: [] for none, null to follow the workspace chain.',
            verbosity: VERBOSITY,
            tools: EXPLICITLY_ASKED_TOOLS,
            selfImprovement: EXPLICITLY_ASKED_SELF,
            imageId: `${IMAGE_ID} null for its initials.`,
            ...SETUP_FIELDS,
        },
    },
    send_message: {
        description:
            'Talk to a coworker and get its answer, which is also how you test one. It waits up to waitSeconds for the run, then returns its final text, or status "running" with a runId to poll with get_run: the run goes on either way. Pass back the sessionId of an answer to continue that conversation.',
        fields: { agentId: "The coworker's id." },
    },
    upsert_skill: {
        description:
            "Create a skill of a coworker, or replace the one of the same name. description says when the coworker loads it, body is the procedure in markdown. files adds or replaces reference documents (the others are kept, removeFiles deletes). Pass slug (list_skills) when renaming one. A skill an app installed is refused.",
        fields: {
            files: 'Reference files, each written whole: read_skill_file before editing one.',
            removeFiles: 'Reference files to delete.',
        },
    },
    answer_card: {
        description:
            'Answer one card a coworker left waiting on the user, in their name (list_pending_cards gives its sessionId and toolCallId): the coworker resumes. A question takes reply with text, or answers for several; an approval or a spend takes approve or decline; a skill proposal approve or decline with its proposalId. Answer only what the user decided. A spend needs their yes in this conversation, then userApproved: true.',
        fields: {},
    },
    start_agent_setup: {
        description:
            'Hand each coworker its own setup: your message reaches its chat and it starts at once, offering its apps and asking its questions there, including for a connector that came back unauthorized. Call it once with every coworker that needs something. A template coworker plays its own install instead. The answer gives the conversationId and runId of each, for show_agents rows.',
        fields: {
            agents: 'Every coworker that still needs something, in one call.',
            'agents.message': 'To the coworker: what to get working and which apps; to offer them with suggest_service and ask the rest with ask_user, never a secret in the chat.',
        },
    },
}

type Schema = { description?: string; properties?: Record<string, Schema>; items?: Schema } & Record<string, unknown>

// The property a dotted path names, through the items of an array.
function propertyAt(schema: Schema, path: string[]): Schema | undefined {
    const [head, ...rest] = path
    const props = schema.properties ?? schema.items?.properties
    const next = head === undefined ? undefined : props?.[head]
    return rest.length === 0 || !next ? next : propertyAt(next, rest)
}

function withDescriptions(schema: Schema, fields: Record<string, string>): Schema {
    const copy = structuredClone(schema)
    for (const [path, description] of Object.entries(fields)) {
        const property = propertyAt(copy, path.split('.'))
        if (!property) throw new Error(`No field ${path} to describe`)
        property.description = description
    }
    return copy
}

// The look of a coworker on the board is changed rarely, and its schema is the heaviest part of
// update_agent: the Chief of Staff gets it apart, on demand, run by the hub as update_agent.
export const LOOK_TOOL_NAME = 'update_agent_look'

function withoutLook(def: ForemanToolDef): ForemanToolDef {
    const schema = structuredClone(def.inputSchema) as Schema
    delete schema.properties?.look
    return { ...def, inputSchema: schema }
}

export function lookToolDef(updateAgent: ForemanToolDef): ForemanToolDef {
    const look = (updateAgent.inputSchema as Schema).properties?.look
    if (!look) throw new Error('update_agent has no look')
    return {
        name: LOOK_TOOL_NAME,
        description: 'Change how a coworker looks on the board and everywhere else: its colour, eyes, mouth, material and sticker. null gives it back the look drawn from its id.',
        inputSchema: { type: 'object', properties: { agentId: { type: 'string' }, look }, required: ['agentId', 'look'] },
    }
}

export function forTheChiefOfStaff(def: ForemanToolDef): ForemanToolDef {
    const override = OVERRIDES[def.name]
    const own = def.name === 'update_agent' ? withoutLook(def) : def
    if (!override) return own
    return { ...own, description: override.description, inputSchema: withDescriptions(own.inputSchema as Schema, override.fields) }
}

export const FOREMAN_OVERRIDDEN_TOOL_NAMES: readonly string[] = Object.keys(OVERRIDES)
