import { REASONING_EFFORTS, providerSchema } from '@rerun/contracts'

import type { ForemanToolDef } from './tool-defs'

// The heaviest account tools, as the Chief of Staff is handed them: the same names, fields, types and
// enums as the account MCP server and the organizations API, with descriptions cut to what it does not
// already read in its charter. Those other surfaces keep theirs: their clients read nothing else.
// A description here is a whole replacement, an `append` goes after the server's own; a field path
// (`setup.prompt`) names a nested property, and `added` puts in a field only the Chief of Staff sends. A
// few tools come out longer than the server's: they carry a rule the charter used to say, so it rides
// with the tool, even one sent on demand.

type Override = { description?: string; append?: string; fields: Record<string, string>; added?: Record<string, Schema> }

const MODEL_PIN_FIELDS: Record<string, string> = {
    connectionId: 'The AI connection to run on, by its id from list_ai_connections.',
    provider: `${providerSchema.options.join(' | ')}: instead of connectionId, only while the workspace has one connection of that provider.`,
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
            'Create a coworker. soul, its system prompt in markdown, is the field that matters most: write it properly. Its model and effort can be set in the same call. It gets every capability: switch one off with update_agent_capabilities only when the user explicitly asks.',
        fields: {
            connectors: 'Catalog slugs to declare on it (see attach_connector).',
            ...MODEL_PIN_FIELDS,
            verbosity: VERBOSITY,
            imageId: IMAGE_ID,
            ...SETUP_FIELDS,
        },
    },
    update_agent: {
        description:
            'Update a coworker: only the fields you pass change. To change what it runs on, read list_ai_connections, pass connectionId with model, and report the runsOn of the answer. Its capabilities are update_agent_capabilities, its look update_agent_look.',
        fields: {
            active: 'false switches it off (runs stop, routines pause, everything kept), true back on (needs a free slot), only when asked. To stop a run: cancel_run.',
            spaceId: 'Move it to this Box; it keeps its files, handle, skills and history.',
            name: 'New display name: the handle and every @mention follow.',
            handle: 'A call key other than the one derived from the name.',
            soul: 'Full replacement of its prompt, in markdown, never empty.',
            ...MODEL_PIN_FIELDS,
            backups:
                "Its own backup models, { connectionId, model } pairs from list_ai_connections, used in order once its subscription hits its limit: [] for none, null to follow the workspace chain. Asked for one coworker's backups, set these rather than the workspace chain, and report the chain the answer gives back.",
            verbosity: VERBOSITY,
            imageId: `${IMAGE_ID} null for its initials.`,
            ...SETUP_FIELDS,
        },
    },
    get_agent: {
        description:
            'The whole picture of one coworker in one call: its SOUL, what it runs on (`runsOn`: connection, provider, model, its default effort, whether it follows the workspace default), its tool families, custom MCP servers and guided-setup answer, the template it came from (`template`, null if none or deleted; a duplicate keeps it, `installedAt` is then the date of the copy), and its skills, scheduled tasks and apps in summary (get_skill and list_schedules for their full text). A part the Box could not read comes back empty and is named in `unavailable`: only a list absent from it is really empty. Read it before changing anything.',
        fields: {},
    },
    get_team_status: {
        append: 'Read it at the moment you answer, before saying what a coworker is doing: never guess it from the board.',
        fields: {},
    },
    // RER-678: asked to stop a coworker, the Chief of Staff deleted it or switched it off.
    cancel_run: {
        description:
            'Stop a run that is still working, by its runId (list_runs, get_run, send_message, run_schedule_now, or the runs in running of get_team_status): the coworker stops at its next step and the run ends as cancelled; what it did stays done. Asked to stop a coworker or what it is doing, do it at once: get_team_status on that coworker, then cancel_run on each of its runs in running (only the one the user means when they named one), and say what it returned. Its stillWorking lists the coworkers still at work: name every one as still working, without guessing why, and stop their runs too only when the user asked to stop everything. Never delete a coworker, switch it off or send it a message to make it stop.',
        fields: {},
    },
    list_ai_connections: {
        append: 'When none matches the subscription or account the user named, say which exist rather than picking the closest.',
        fields: {},
    },
    upsert_trigger: {
        append: 'test_trigger it after creating one.',
        fields: {},
    },
    // RER-1765: asked to change a skill of the Brain, the Chief of Staff only had skill_edit, which refuses it.
    update_brain_skill: {
        append: 'The one way to change a skill of the Brain: skill_edit and skill_update refuse it. It changes for every coworker that uses it, so first call request_approval naming the skill and what changes, end your turn, and call it with userApproved: true only once they approved, never after a no. Who uses it and who may edit it stay as they are.',
        fields: {},
        added: { userApproved: { type: 'boolean', description: 'True only once the user approved this change with request_approval in this conversation.' } },
    },
    upsert_schedule: {
        fields: {
            script: 'A shell command run as it is, with no model and no credit, for a fixed job that needs no judgement (a script, a backup, a sync) on the coworker whose files it runs; the team hears only of a failure.',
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
            'Answer one card a coworker left waiting on the user, in their name (list_pending_cards gives its sessionId and toolCallId): the coworker resumes. A question takes reply with text, or answers for several; an approval or a spend takes approve or decline; a skill proposal approve or decline with its proposalId. Answer only what the user decided. A spend needs their yes in this conversation, then userApproved: true. A key, an app to connect, a sign-in, a browser or a computer stay with the user: name the card and the coworker.',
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

function withDescriptions(schema: Schema, fields: Record<string, string>, added: Record<string, Schema> = {}): Schema {
    const copy = structuredClone(schema)
    if (Object.keys(added).length > 0) copy.properties = { ...copy.properties, ...structuredClone(added) }
    for (const [path, description] of Object.entries(fields)) {
        const property = propertyAt(copy, path.split('.'))
        if (!property) throw new Error(`No field ${path} to describe`)
        property.description = description
    }
    return copy
}

// The look of a coworker on the board and its capabilities are changed rarely, and their schemas are
// the heaviest part of update_agent: the Chief of Staff gets each apart, on demand, run by the hub as
// update_agent. A new coworker gets every capability, so create_agent leaves them out too.
export const LOOK_TOOL_NAME = 'update_agent_look'
export const CAPABILITIES_TOOL_NAME = 'update_agent_capabilities'

const CAPABILITY_FIELDS = ['tools', 'selfImprovement'] as const
// The `data` of send_message serves a program that calls the API: the Chief of Staff would copy the values itself.
const FIELDS_APART: Readonly<Record<string, readonly string[]>> = { create_agent: CAPABILITY_FIELDS, update_agent: ['look', ...CAPABILITY_FIELDS], send_message: ['data'] }

function withoutFieldsApart(def: ForemanToolDef): ForemanToolDef {
    const apart = FIELDS_APART[def.name]
    if (!apart) return def
    const schema = structuredClone(def.inputSchema) as Schema
    for (const field of apart) delete schema.properties?.[field]
    return { ...def, inputSchema: schema }
}

function fieldsOf(updateAgent: ForemanToolDef, names: readonly string[]): Record<string, Schema> {
    const properties = (updateAgent.inputSchema as Schema).properties ?? {}
    return Object.fromEntries(
        names.map(name => {
            const property = properties[name]
            if (!property) throw new Error(`update_agent has no ${name}`)
            return [name, property]
        }),
    )
}

export function lookToolDef(updateAgent: ForemanToolDef): ForemanToolDef {
    return {
        name: LOOK_TOOL_NAME,
        description: 'Change how a coworker looks on the board and everywhere else: its colour, eyes, mouth, material and sticker. null gives it back the look drawn from its id.',
        inputSchema: { type: 'object', properties: { agentId: { type: 'string' }, ...fieldsOf(updateAgent, ['look']) }, required: ['agentId', 'look'] },
    }
}

// RER-253: the Chief of Staff switched families off a coworker nobody asked it to.
export function capabilitiesToolDef(updateAgent: ForemanToolDef): ForemanToolDef {
    return {
        name: CAPABILITIES_TOOL_NAME,
        description: `Switch a coworker's capability families or its self-improvement, only when the user explicitly asks: the user said "no browser", pass {"browser": false}. A new coworker has every one.`,
        inputSchema: { type: 'object', properties: { agentId: { type: 'string' }, ...fieldsOf(updateAgent, CAPABILITY_FIELDS) }, required: ['agentId'] },
    }
}

function describedAnew(def: ForemanToolDef, { description, append }: Override): string {
    if (description !== undefined) return description
    return append ? `${def.description} ${append}` : def.description
}

export function forTheChiefOfStaff(def: ForemanToolDef): ForemanToolDef {
    const override = OVERRIDES[def.name]
    const own = withoutFieldsApart(def)
    if (!override) return own
    return { ...own, description: describedAnew(own, override), inputSchema: withDescriptions(own.inputSchema as Schema, override.fields, override.added) }
}

export const FOREMAN_OVERRIDDEN_TOOL_NAMES: readonly string[] = Object.keys(OVERRIDES)
