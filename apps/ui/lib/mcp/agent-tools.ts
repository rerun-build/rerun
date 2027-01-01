import { agentScriptInputSchema, agentTaskInputSchema, COWORKER_EYES, COWORKER_MATERIALS, COWORKER_MOUTHS, COWORKER_PALETTE, COWORKER_STICKER_MAX_CHARS, COWORKER_STICKER_SIZE, FOREMAN_AGENT_ID, MAX_MEMORY_CHARS, MAX_TEXT_WRITE_CHARS, REASONING_EFFORTS, SELF_IMPROVEMENT_KEYS, TOOL_KEYS } from '@rerun/contracts'
import { z } from 'zod'
import { CONNECTOR_TOOL_DEFS } from './connector-tools'
import { DATABASE_TOOL_DEFS } from './database-tools'
import { COWORKER_BACKUPS_PROPERTY, MODEL_TOOL_DEFS } from './model-tools'

export const MAX_MEMORIES_PER_CALL = 100
export const MAX_BOXES_PER_CALL = 50
export const MAX_UPLOAD_MB = 5

// The tools that shape a coworker: its prompt, skills, routines, triggers, connectors and database.
// Same shape as the setup a template capture asks for, on purpose: an agent written from here and an
// agent captured into a template answer the same question in the same words.
const SETUP_PROPERTY = {
    type: 'object',
    description:
        'The guided setup this coworker runs on the account of whoever installs it, from a share link or a template. `required: false` means it works out of the box; `required: true` means the copy opens on a "Start installation" button and runs `prompt` on its own to walk its new owner through the setup. Answering here also marks the setup done for this agent: you are its author, so it never installs itself.',
    properties: {
        required: { type: 'boolean' },
        prompt: { type: 'string', description: 'Addressed to the coworker, not to the user: what to check, what to ask for with ask_user, what to test. Required when `required` is true, and erased when it is false.' },
    },
    required: ['required'],
} as const

// Which AI connection and model a coworker runs on, and how long that model thinks, the same fields at
// creation and on an update. `connectionId` is the one that names a subscription: two Claude accounts are both
// `claude`, and only the id tells them apart.
const MODEL_PIN_PROPERTIES = {
    connectionId: {
        type: 'string',
        description:
            'The AI connection (a subscription or an API key) to run on, by its id from list_ai_connections. This is how you pick one account among several of the same provider. It is checked: an unknown id, a connection that is not signed in or a model it does not serve is refused with what is available.',
    },
    provider: {
        type: 'string',
        description:
            'rerun | anthropic | claude | codex | grok | antigravity | kimi | openai | google | openrouter | opencode | custom. `antigravity` is a Google AI plan (Gemini by subscription), `kimi` a Kimi Code plan. A shortcut for `connectionId` that only works while the workspace has a single connection of that provider; with several, the call is refused and lists them. It replaces whatever connection the coworker was pinned to.',
    },
    model: {
        type: ['string', 'null'],
        description:
            'A model the connection serves, as list_ai_connections spells it. Omit it at creation and the coworker runs the workspace default model, following it whenever that default changes. Pass null to go back to that after pinning one: it also drops the pinned connection. On the `rerun` provider: rerun-max. On `opencode` the id carries its catalog: `go/…` is paid by the Go plan, `console/…` by the account credits.',
    },
    effort: {
        type: ['string', 'null'],
        description:
            `How long the model thinks before it answers: ${REASONING_EFFORTS.join(' | ')}, set with the model it goes with. A coworker that follows the workspace default takes none, so pass \`model\` with it. Each model takes its own slice of these levels; one it does not take is refused with the ones it does. Pass null for the provider's own default. Changing \`model\` without \`effort\` keeps the level already saved, brought down to the deepest the new model takes. The response's \`runsOn.effort\` is the level really saved: report that one.`,
    },
} as const

// The same pin on a scheduled task or a trigger, where picking nothing means following the coworker.
const AUTOMATION_MODEL_PIN_PROPERTIES = {
    connectionId: { type: 'string', description: 'Run this one on a given AI connection, by its id from list_ai_connections, instead of the one its coworker runs on. Goes with `model`.' },
    model: { type: ['string', 'null'], description: 'Run this one on a model of its own. Omit it and it runs whatever its coworker runs, following it when that changes. Pass null to go back to that.' },
    effort: {
        type: ['string', 'null'],
        description: `How long the model thinks on this one's runs: ${REASONING_EFFORTS.join(' | ')}, checked against the model it runs (its own, else its coworker's) and refused with the levels that model takes. Left out, it keeps the one it has, a change of model included; null takes it off, and the runs then think as long as the coworker does on its own model, or the provider's default on another one. The response carries the \`effort\` saved: report that one.`,
    },
} as const

const { type: scriptType, properties: scriptProperties, additionalProperties: scriptAdditional } = z.toJSONSchema(agentScriptInputSchema, { io: 'input' })

const SCRIPT_PROPERTY = {
    type: scriptType,
    properties: scriptProperties,
    additionalProperties: scriptAdditional,
    description:
        'Run `body` as a shell command, as it is, with no model and no credit: for a fixed command that needs no judgement (a Python script, a backup, a sync). Never with `model`, `connectionId` or `effort`. Each run keeps its exit code and its output, and the team hears of a failure. On the workspace machine it runs with the coworker\'s rights; on a linked computer, only what its owner lets through without anyone in a chat. On an update, it changes where and how a script runs: a task stays an instruction or a script, delete and recreate to change that.',
}

const { $schema: _taskDialect, ...taskSchema } = z.toJSONSchema(agentTaskInputSchema, { io: 'input' })

const TASK_PROPERTY = {
    ...taskSchema,
    description:
        "Run a task the user showed this coworker on its screen, in its browser, as it was shown, with no model and no credit. Leave `body`, `script`, `model`, `connectionId` and `effort` out. It sends for real at every run, with the same values, and stops with a failure the team hears of at the first step the site does not allow. A value nobody gave you is asked for, never made up. On an update, it changes the values and the settings of a task that already runs one.",
}

// Every key listed, never `additionalProperties: { type: 'boolean' }`: the engine's AI SDK closes each object it
// sends a model, so a record reaches the Chief of Staff with no key allowed and `{}` as its only value (RER-742).
function switchesProperty(keys: readonly string[], description: string) {
    return { type: 'object', description, properties: Object.fromEntries(keys.map(key => [key, { type: 'boolean' }])), additionalProperties: false }
}

export const AGENT_TOOL_DEFS = [
    {
        name: 'list_spaces',
        description: 'List the Boxes of the account. A Box groups the coworkers of one team, client or project. Call this first when you need a spaceId to create a coworker.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'create_boxes',
        description:
            'Create one Box per name, in order: a Box is a rectangle on the board that groups the coworkers of a team, a client or a project. It is free and instant, and holds no machine nor data of its own: every coworker of the workspace keeps running on the same machine. The order draws the board: the first name lands at the centre and the ones after it against its faces. The first Box of a workspace also claims its machine, which takes a few seconds. You become a manager of the Boxes you create. The answer gives each Box its spaceId, to pass to create_agent or update_agent.',
        inputSchema: {
            type: 'object',
            properties: { names: { type: 'array', items: { type: 'string' }, maxItems: MAX_BOXES_PER_CALL, description: `One name per Box, in the order they should read on the board, ${MAX_BOXES_PER_CALL} at most in one call.` } },
            required: ['names'],
        },
    },
    {
        name: 'rename_box',
        description: 'Rename a Box. The name is what people read on the board, nothing else depends on it. Needs Can manage on the Box.',
        inputSchema: {
            type: 'object',
            properties: { spaceId: { type: 'string' }, name: { type: 'string' } },
            required: ['spaceId', 'name'],
        },
    },
    {
        name: 'delete_box',
        description: 'Delete a Box. It has to be empty first: move its coworkers to another Box with update_agent and spaceId, or delete them. Needs Can manage on the Box. Requires confirm: true.',
        inputSchema: {
            type: 'object',
            properties: { spaceId: { type: 'string' }, confirm: { type: 'boolean' } },
            required: ['spaceId', 'confirm'],
        },
    },
    {
        name: 'list_agents',
        description: 'List the coworkers of the account: id, display name, handle (the mention/call key), description and Box. The id returned here is what every other tool takes as agentId.',
        inputSchema: {
            type: 'object',
            properties: { spaceId: { type: 'string', description: 'Optional: restrict to one Box.' } },
        },
    },
    {
        name: 'get_team_status',
        description:
            'What each coworker is doing right now, read from the machine at the moment of the call (the status list_agents carries can be stale). For each: `status` (working, waiting_human, error, idle, offline, switched_off, unconfigured), the runs in flight with their trigger, start and step count, the conversations waiting on a person (an approval, a question, a connector to sign in), and the last run that ended, with its error when it failed. Call this to answer who is working, what is blocked or who is in error.',
        inputSchema: {
            type: 'object',
            properties: {
                spaceId: { type: 'string', description: 'Optional: restrict to one Box.' },
                agentId: { type: 'string', description: 'Optional: restrict to one coworker.' },
            },
        },
    },
    {
        name: 'get_agent',
        description:
            'Full picture of one coworker in a single call, to read before changing anything: its SOUL (its system prompt), what it runs on (`runsOn`: the AI connection, provider and model it resolves to, the reasoning effort of its conversations, null for the provider default, and whether it follows the workspace default), enabled tool families, custom MCP servers, its guided-setup answer with the install instructions behind it, the template it was installed from (`template`: `{ id, slug, name, installedAt }`, null when it has none or the template was deleted; a duplicate keeps the template, with the date of the copy), its skills, scheduled tasks and apps. Skills and scheduled tasks are summarised: get_skill and list_schedules give their full text. A part the Box could not read comes back empty (`runsOn` keeps its provider and model but loses `connectionName`) and is named in `unavailable` (e.g. ["schedules"]): only a list absent from it is really empty.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' } },
            required: ['agentId'],
        },
    },
    {
        name: 'create_agent',
        description:
            'Create a coworker. `soul` is its system prompt in markdown — who it is, what it owns, how it works — and it is the single most important field, so write it properly rather than leaving it empty. Its model and its reasoning effort can be set here, in the same call. Leave `tools` and `selfImprovement` out: a new coworker gets every capability, including improving its own prompt and installing its own tools, and that is what the user expects. Pass them only to switch off what the user explicitly asked to switch off, and then switch it off there rather than forbidding it in the soul. The coworker is placed on the account board and is immediately visible in the app.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Free display name, e.g. "Content Manager".' },
                description: { type: 'string', description: 'One line on what this coworker is for.' },
                soul: { type: 'string', description: 'The coworker system prompt, in markdown.' },
                spaceId: { type: 'string', description: 'Optional when the account has a single Box.' },
                connectors: { type: 'array', items: { type: 'string' }, description: 'Optional catalog slugs to declare on the coworker (see attach_connector). The response gives each one its real status.' },
                ...MODEL_PIN_PROPERTIES,
                verbosity: { type: 'string', description: 'How long its answers to the user are: minimal | concise | normal | detailed. Defaults to normal, the model native behaviour. It shapes the prose only, never how much work the coworker does.' },
                tools: switchesProperty(
                    TOOL_KEYS,
                    'Capability families, all on by default except createAgent (creating other coworkers). Leave it out unless the user explicitly asks to switch a family off, even when the coworker seems not to need one: the user said "no browser", pass {"browser": false}.',
                ),
                selfImprovement: switchesProperty(
                    SELF_IMPROVEMENT_KEYS,
                    'All on by default: the coworker improves its own prompt and installs the tools its work needs. Leave it out unless the user explicitly asks to switch allowSoulEdit or allowToolInstall off.',
                ),
                imageId: {
                    type: 'string',
                    description: 'Only in a workspace an organization runs under its own brand: the id of an image of its library (GET /organization/coworker-images of the organization API) the coworker wears instead of a character. Left out, it shows its initials.',
                },
                setup: SETUP_PROPERTY,
            },
            required: ['name'],
        },
    },
    {
        name: 'update_agent',
        description:
            'Update a coworker. Every field is optional and only what you pass is changed. Use `soul` to rewrite its prompt. Never change `tools` or `selfImprovement` unless the user explicitly asked for that change. To change what it runs on, read list_ai_connections first and pass `connectionId` with `model`, and `effort` for how long it thinks; the response then carries `runsOn`, the connection, model and effort it really resolves to, which is what to report. Renaming moves the handle too: it is re-derived from the new `name`, and every @oldhandle written into the other coworkers (souls, skills, scheduled tasks, memories) is rewritten to the new one. Pass `handle` only to set a call key that differs from the name. Pass `spaceId` to move the coworker to another Box. Pass `active` only when the user asks to switch the coworker off or back on.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                active: {
                    type: 'boolean',
                    description:
                        'false switches the coworker off: its runs in flight stop, its routines and triggers pause, and it answers nobody, while its SOUL, skills, memory, files and place on the board are kept. true switches it back on, with exactly the routines that were running, and needs a free coworker slot on the plan. To stop what it is doing right now, use cancel_run instead.',
                },
                spaceId: {
                    type: 'string',
                    description:
                        'Move the coworker to this Box. A Box is a rectangle on the account board, not a machine: the coworker keeps its files, its handle, its skills and its history. It lands on the first free cell of that Box.',
                },
                name: { type: 'string', description: 'New display name. The handle is re-derived from it and @mentions of the old handle are rewritten.' },
                handle: { type: 'string', description: 'The mention / call key, when it should differ from the one derived from the name. Existing @handle references are rewritten.' },
                description: { type: 'string' },
                soul: { type: 'string', description: 'Full replacement of the system prompt, in markdown. An empty soul is refused: leave it out to keep the current one.' },
                ...MODEL_PIN_PROPERTIES,
                ...COWORKER_BACKUPS_PROPERTY,
                verbosity: { type: 'string', description: 'How long its answers to the user are: minimal | concise | normal | detailed. Defaults to normal, the model native behaviour. It shapes the prose only, never how much work the coworker does.' },
                tools: switchesProperty(TOOL_KEYS, 'Capability families to switch, only when the user explicitly asks: the user said "give it the browser back", pass {"browser": true}; "take its shell away", {"shell": false}.'),
                selfImprovement: switchesProperty(SELF_IMPROVEMENT_KEYS, 'Only when the user explicitly asks to switch allowSoulEdit or allowToolInstall.'),
                setup: SETUP_PROPERTY,
                imageId: {
                    type: ['string', 'null'],
                    description: 'Only in a workspace an organization runs under its own brand, where coworkers wear a picture instead of a character: the id of an image of its library (GET /organization/coworker-images of the organization API). null goes back to its initials.',
                },
                look: {
                    type: ['object', 'null'],
                    description: `How its buddy looks on the board and everywhere else: the colour of its top, its eyes, its mouth and the material its block is made of (classic, the default, is the plain block), and the sticker printed on its top on the board. Pass null to give it back the look drawn from its id. The color is any #rrggbb; the palette offers ${COWORKER_PALETTE.join(', ')}. Avoid amber, red and cyan: on the board the whole block takes them while it works, breaks or waits.`,
                    properties: {
                        eyes: { type: 'string', enum: [...COWORKER_EYES] },
                        mouth: { type: 'string', enum: [...COWORKER_MOUTHS] },
                        color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
                        material: { type: 'string', enum: [...COWORKER_MATERIALS] },
                        sticker: {
                            type: ['object', 'null'],
                            description: `Leave it out to keep the sticker it wears, null to take it off. { kind: "icon", icon } names an icon of the app's pack (PascalCase, "Rocket"; a name the pack does not know prints nothing), { kind: "emoji", emoji } holds a single emoji, { kind: "image", src } a PNG data URL of ${COWORKER_STICKER_SIZE}×${COWORKER_STICKER_SIZE} pixels, ${COWORKER_STICKER_MAX_CHARS} characters at most. list_agents shows a picture as { kind: "image" } without its src: sent back as it is, it keeps that picture.`,
                            properties: { kind: { type: 'string', enum: ['icon', 'emoji', 'image'] }, icon: { type: 'string' }, emoji: { type: 'string' }, src: { type: 'string' } },
                            required: ['kind'],
                        },
                    },
                    required: ['eyes', 'mouth', 'color'],
                },
            },
            required: ['agentId'],
        },
    },
    ...MODEL_TOOL_DEFS,
    {
        name: 'delete_agent',
        description: 'Permanently delete a coworker, with its skills, scheduled tasks, memory and workspace files. Irreversible. Requires confirm: true.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, confirm: { type: 'boolean' } },
            required: ['agentId', 'confirm'],
        },
    },

    {
        name: 'list_skills',
        description:
            'List a coworker skills: slug, name, description and the paths of the reference files each one carries. A skill is a procedure the coworker loads on demand when the task matches its description. A skill an app installed comes back flagged `readOnly` with its `connector`: it belongs to that app and can only change by reconfiguring it.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' } },
            required: ['agentId'],
        },
    },
    {
        name: 'get_skill',
        description:
            'Read one skill in full: its body, plus every reference file it carries with its size in bytes. The files content is not included — read one with read_skill_file when the body points at it.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' } },
            required: ['agentId', 'slug'],
        },
    },
    {
        name: 'read_skill_file',
        description:
            'Read one 100,000-character page of a reference file bundled with a skill, e.g. references/format.md. One file per call: get_skill lists what a skill carries, this returns the requested page and nextOffset when more remains. Read before rewriting it through upsert_skill, since that call replaces a file whole.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                slug: { type: 'string' },
                path: { type: 'string', description: 'Path of the file inside the skill folder, as returned by get_skill.' },
                offset: { type: 'integer', minimum: 0, description: 'Character offset to start at. Omit or pass 0 for the first page; use nextOffset to continue.' },
            },
            required: ['agentId', 'slug', 'path'],
        },
    },
    {
        name: 'upsert_skill',
        description:
            'Create a skill, or replace it when one with the same name already exists. `description` is what makes the coworker decide to load the skill, so state when to use it. `body` is the markdown procedure. `files` adds or replaces reference documents the skill body can point to, which keeps the body short; a file already on the skill and not listed again is kept, and `removeFiles` is how one goes away. The body and `files` are written in one atomic swap; `removeFiles` runs after it, so a failed deletion leaves that file behind. Pass `slug` (from list_skills) to update a skill whose name you are also changing — without it, a new name creates a second skill. A skill an app installed is refused, by slug or by a name that lands on it: reconfigure the app instead.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                name: { type: 'string' },
                slug: { type: 'string', description: 'Existing skill to update, when the name is changing too.' },
                description: { type: 'string', description: 'When the coworker should reach for this skill.' },
                body: { type: 'string', description: 'The procedure, in markdown.' },
                files: {
                    type: 'array',
                    description: 'Optional reference files, e.g. [{"path": "references/api.md", "content": "…"}]. A file is written whole, so read_skill_file first when editing one.',
                    items: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
                },
                removeFiles: {
                    type: 'array',
                    description: 'Reference files to delete from the skill, e.g. ["references/old.md"]. Applied once the skill itself is written.',
                    items: { type: 'string' },
                },
            },
            required: ['agentId', 'name', 'body'],
        },
    },
    {
        name: 'write_memory',
        description: `Add memories to a coworker: what it knows about its owner, their preferences, facts it learned. Each entry is one memory, indexed for recall. Up to ${MAX_MEMORIES_PER_CALL} entries per call and ${MAX_MEMORY_CHARS.toLocaleString('en-US')} characters each; split a long memory file into one entry per fact or section, and call again for more. Entries that fail are listed in \`failed\` with the reason, the others are kept.`,
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                memories: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            content: { type: 'string', description: 'The memory, in plain text or markdown.' },
                            kind: { type: 'string', description: 'preference | fact | learned | note | task. Defaults to note.' },
                            tags: { type: 'array', items: { type: 'string' } },
                        },
                        required: ['content'],
                    },
                },
            },
            required: ['agentId', 'memories'],
        },
    },
    {
        name: 'upload_workspace_file',
        description: `Write one file into the coworker's own workspace folder, creating the folders on the way and replacing a file already at that path. \`path\` is relative to the workspace, e.g. "notes/clients.md". Text goes as is (encoding utf8, the default); a binary file goes base64-encoded with encoding base64. Up to ${MAX_UPLOAD_MB} MB either way, once decoded. One file per call.`,
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                path: { type: 'string' },
                content: { type: 'string' },
                encoding: { type: 'string', enum: ['utf8', 'base64'] },
            },
            required: ['agentId', 'path', 'content'],
        },
    },
    {
        name: 'delete_skill',
        description: "Delete a skill and its files. Requires confirm: true. An app's own skill is refused: uninstall that app to remove it.",
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' }, confirm: { type: 'boolean' } },
            required: ['agentId', 'slug', 'confirm'],
        },
    },

    {
        name: 'list_schedules',
        description:
            'List a coworker scheduled tasks in full: slug, name, `body` (the instruction the coworker receives when it fires), cron or one-off date, timezone, the connection, model and reasoning effort of its own when it has them (null means it follows its coworker), enabled state and last run. This is the way to audit what an existing scheduled task actually does.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' } },
            required: ['agentId'],
        },
    },
    {
        name: 'upsert_schedule',
        description:
            'Create a scheduled task, or update it when `slug` is given. `body` is the instruction the coworker receives when it fires, written as if you were talking to it; with `script`, it is a shell command run as it is, with no model, for a fixed job that needs no judgement. Pass `cron` for a recurring task (5-field cron) or `runAt` for a one-off ISO date: something to do once ("at 7pm") is always `runAt`, never a cron. It runs on whatever its coworker runs unless you pass `model` (and `connectionId`) to give it a model of its own. Three things to know: passing `body` on an update replaces the whole instruction, so read the current one with list_schedules and edit that text — never write a body from memory; the slug is derived from the name when it is created, never changes and is what run_schedule_now and delete_schedule address, so read it back from the response; and on an update `cron` makes it recurring and `runAt` a one-off, dropping the other — never delete and recreate it for that.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                slug: { type: 'string', description: 'Omit to create, pass an existing slug to update.' },
                name: { type: 'string', description: 'Required to create. On an update, renames it: its slug and its runs stay. Rename this way, never by deleting and recreating the task.' },
                description: { type: 'string' },
                body: { type: 'string', description: 'The instruction sent to the coworker when the task fires, or the shell command a script runs.' },
                cron: { type: 'string', description: 'e.g. "0 9 * * 1" for every Monday at 9.' },
                runAt: { type: 'string', description: 'ISO date for a one-off run. Deleted once its run succeeds; a later date runs one that already ran again.' },
                timezone: { type: 'string', description: 'IANA timezone, e.g. "Europe/Paris".' },
                everyWeeks: { type: 'integer', description: 'With a cron: run it only one week out of this many, e.g. 2 for every other week. 1 goes back to every week.' },
                weeksFrom: { type: 'string', description: 'With everyWeeks: a date (YYYY-MM-DD) in the first week it runs. Left out, the week of its next run.' },
                enabled: { type: 'boolean' },
                ...AUTOMATION_MODEL_PIN_PROPERTIES,
                script: SCRIPT_PROPERTY,
                task: TASK_PROPERTY,
            },
            required: ['agentId'],
        },
    },
    {
        name: 'run_schedule_now',
        description:
            'Fire a scheduled task immediately, without waiting for its cron. Works on a disabled task too, and does not enable it or touch its last-run date, so it is safe for testing an instruction before putting the task live. Returns a runId — read the outcome with get_run.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' } },
            required: ['agentId', 'slug'],
        },
    },
    {
        name: 'delete_schedule',
        description: 'Delete a scheduled task. Requires confirm: true.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' }, confirm: { type: 'boolean' } },
            required: ['agentId', 'slug', 'confirm'],
        },
    },

    {
        name: 'list_triggers',
        description:
            'List a coworker webhook triggers in full: slug, name, `body` (the instruction the coworker receives when the URL is called), accepted HTTP methods, enabled state, the connection, model and reasoning effort of its own when it has them (null means it follows its coworker), how many times it fired, and `url`, the public webhook address to paste into the other service. That URL carries the secret, so treat every one of them as a credential.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' } },
            required: ['agentId'],
        },
    },
    {
        name: 'upsert_trigger',
        description:
            'Create a webhook trigger, or update it when `slug` is given. It gives the coworker a public URL: whoever calls it starts a run. `body` is the instruction the coworker receives, and the caller HTTP payload is appended to it automatically inside a <trigger_payload> block, so write the instruction as "a Stripe refund event arrives, do X with it", not as if the payload had to be fetched. `methods` defaults to POST alone. The response carries the full `url`, which is a secret: anyone holding it can fire the coworker. Three things to know: passing `body` on an update replaces the whole instruction, so read the current one with list_triggers and edit that text — never write a body from memory; the slug is derived from the name and is what test_trigger, rotate_trigger_token and delete_trigger address, so read it back from the response; and a trigger cannot be renamed, because the public URL is built from the slug, so delete and recreate, knowing the URL changes.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                slug: { type: 'string', description: 'Omit to create, pass an existing slug to update.' },
                name: { type: 'string' },
                description: { type: 'string' },
                body: { type: 'string', description: 'The instruction sent to the coworker when the URL is called.' },
                methods: {
                    type: 'array',
                    description: 'Accepted HTTP methods, e.g. ["POST"]. Defaults to ["POST"].',
                    items: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
                },
                enabled: { type: 'boolean' },
                ...AUTOMATION_MODEL_PIN_PROPERTIES,
            },
            required: ['agentId'],
        },
    },
    {
        name: 'test_trigger',
        description:
            'Fire a trigger yourself with a sample payload, to check the instruction before handing the URL to another service. Returns a runId, and get_run reads the outcome. This is a real fire, not a dry run: it counts towards the trigger fire count and updates its last-fired date. It also needs the trigger to be enabled. Unlike run_schedule_now, firing a disabled trigger fails, because the engine answers a disabled trigger exactly like a missing one.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string' },
                slug: { type: 'string' },
                body: { type: ['string', 'object'], description: 'The payload. An object is sent as JSON. Defaults to empty.' },
                method: { type: 'string', description: 'Defaults to the first method the trigger accepts.', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
                query: { type: 'string', description: 'Query string to simulate, without the leading "?".' },
                contentType: { type: 'string', description: 'Defaults to application/json when the body is JSON.' },
            },
            required: ['agentId', 'slug'],
        },
    },
    {
        name: 'rotate_trigger_token',
        description: 'Issue a new secret for a trigger and return its new URL. The previous URL stops working immediately, so every service already configured with it has to be updated. Use this when a URL has leaked.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' } },
            required: ['agentId', 'slug'],
        },
    },
    {
        name: 'delete_trigger',
        description: 'Delete a webhook trigger. Its URL stops working at once and any service calling it starts failing. Requires confirm: true.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, slug: { type: 'string' }, confirm: { type: 'boolean' } },
            required: ['agentId', 'slug', 'confirm'],
        },
    },

    {
        name: 'send_message',
        description:
            'Talk to a coworker and get its answer. This is how you test an agent: no scheduled task needed. The call waits up to `waitSeconds` for the run to finish and returns the final text; if the coworker is still working when that runs out it returns status "running" with a runId, and the run carries on — poll get_run for the result. A call cut on your side does not take the message back: the run still goes on, and list_runs finds it. Pass `sessionId` to continue an earlier conversation instead of starting a fresh one. The answer names the conversation twice: `sessionId` is the engine id, the one to pass back here to continue it; `conversationId` is the conversation as the app knows it, null when the app could not record it. With agentId "' + FOREMAN_AGENT_ID + '" the message goes to the Chief of Staff, in a conversation of the member who created this key that nobody else reads: there `sessionId` and `conversationId` are the same id, and the Chief of Staff acts with that member\'s rights.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string', description: `A coworker's id, or "${FOREMAN_AGENT_ID}" for the Chief of Staff.` },
                message: { type: 'string' },
                sessionId: { type: 'string', description: 'Continue this conversation. Omit to start a new one.' },
                waitSeconds: { type: 'number', description: 'How long to wait for the answer. Default 120, max 150.' },
                data: {
                    type: ['object', 'string'],
                    description: `Values for a script of the coworker, such as a signed token: a JSON object, or its JSON text, up to ${MAX_TEXT_WRITE_CHARS} characters. It is written to a JSON file attached to the message, so no model copies the values: ask the coworker to pass the path of the file to its script. Coworkers only, not the Chief of Staff.`,
                },
            },
            required: ['agentId', 'message'],
        },
    },
    {
        name: 'start_call',
        description:
            'Open a live voice call with a coworker, or with the Chief of Staff (agentId "' +
            FOREMAN_AGENT_ID +
            '"), for an app of your own to talk through over HTTP: the same call as in the Rerun mobile app, in the same conversation. It answers a `token` (2 hours) and three URLs, each called with `Authorization: Bearer <token>`. POST `turn` with an empty body first: the coworker picks up and greets. Add ?conversationId= with the conversationId of that first `turn` event to every later turn, so the call keeps its conversation if Rerun restarts. Then POST `turn` with the recording of what the caller said (wav, mp3, m4a, webm, ogg or flac, under 10 MB, its format named by ?format= or the Content-Type), or with JSON {"text"} when your app transcribes itself. Each turn answers a stream of server-sent events: `heard` (what was understood), `turn` (conversationId, runId), then for each sentence of the answer `sentence` (index, text) followed by its voice in `audio` events (index, base64 MP3), and `done` (status) last. `speech` false means this server has no voice for the language of the call: read the sentences with your own. POST `interrupt` when the caller talks over the coworker, or simply send the next turn: the answer in flight stops and its run is cancelled. POST `end` to hang up. The conversation, titled "Call", shows in the Rerun app. Two calls at most are open at once in a workspace.',
        inputSchema: {
            type: 'object',
            properties: {
                agentId: { type: 'string', description: `A coworker's id, or "${FOREMAN_AGENT_ID}" for the Chief of Staff.` },
                sessionId: { type: 'string', description: 'Continue this conversation, as send_message takes it. Omit to open a new one.' },
                language: { type: 'string', description: 'The language the call is held in, e.g. "de" or "fr-CA". Default: the language of the member who created this key.' },
                voice: { type: 'string', description: 'A voice id among the `voices` this call answers for its language. Default: the first one.' },
            },
            required: ['agentId'],
        },
    },
    {
        name: 'list_runs',
        description: 'Recent executions of a coworker, newest first: status, what triggered them and who started them (`starter`), model, tokens (as in get_run: the cache and reasoning ones are parts of inputTokens and outputTokens), cost and error. Use it to see whether a scheduled task or a message actually did anything.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, limit: { type: 'number', description: 'Default 20, max 200.' } },
            required: ['agentId'],
        },
    },
    {
        name: 'get_run',
        description: 'One execution: its final output, status, error, token usage and cost, who started it (`starter`: a person, another coworker, a schedule, a webhook, the API...) and, for a run another coworker called, that coworker and its conversation (`originAgentId`, `originSessionId`). `cachedInputTokens` (read from the prompt cache) and `cacheWriteTokens` (written to it) are parts of `inputTokens`, `reasoningTokens` a part of `outputTokens`: never add them up. While it runs, toolCallsSoFar and lastToolCallAt tell whether it is moving: on a Claude or ChatGPT subscription its steps, tokens and output only land when its turn ends. Set includeToolCalls to also get every tool the coworker called with its input and result, which is what you read when the output is not what you expected. Each input and result is cut at 2,000 characters with a [truncated] marker: a preview to diagnose from, not the full payload.',
        inputSchema: {
            type: 'object',
            properties: { agentId: { type: 'string' }, runId: { type: 'string' }, includeToolCalls: { type: 'boolean' } },
            required: ['agentId', 'runId'],
        },
    },

    ...DATABASE_TOOL_DEFS,
    ...CONNECTOR_TOOL_DEFS,
] as const
