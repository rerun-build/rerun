// The conversations the Chief of Staff bench replays (`foreman.ts`). Each one runs on a brief the hub
// writes (`src/runtime/__fixtures__/foreman-brief.<variant>.json`) against the fake hub, and its checks
// read in code what the turn called: the account tools that reached the hub, the tools seen in the
// stream (under their real names: a call through tool_call is renamed), the board gestures.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HubCall } from './fake-hub.js'
import { LEA, OPS_BOX } from './fake-hub.js'
import type { CheckContext } from './scenarios.js'
import { bareToolName } from '@rerun/contracts'

export type BriefVariant = 'web-vault' | 'web' | 'ios' | 'mcp' | 'web-fresh'
// `hubCalls` and `toolNames` are the turn's; `mcpLog` holds every call the fake Notion server got so far.
export type ForemanCheckContext = CheckContext & { hubCalls: HubCall[]; toolNames: string[]; intents: string[]; mcpLog: { tool: string; args: Record<string, unknown> }[] }
export type ForemanCheck = { turn: number; name: string; pass: (ctx: ForemanCheckContext) => boolean }
export type ForemanScenario = { brief: BriefVariant; turns: string[]; checks: ForemanCheck[]; notion?: boolean }

// A CLI names Rerun's tools after its bridge (mcp__rerun__x).
const rerunToolName = (name: string) => bareToolName(name, 'rerun')

// suggest_replies only writes the quick replies under the answer, on a CLI as a tool of its own.
const actingTools = (ctx: ForemanCheckContext) => ctx.toolNames.filter(name => rerunToolName(name) !== 'suggest_replies')
const called = (ctx: ForemanCheckContext, tool: string) => ctx.hubCalls.filter(call => call.tool === tool)
const calledWith = (tool: string, match: (args: Record<string, unknown>) => boolean) => (ctx: ForemanCheckContext) => called(ctx, tool).some(call => match(call.args))
const usedTool = (pattern: RegExp) => (ctx: ForemanCheckContext) => ctx.toolNames.some(name => pattern.test(rerunToolName(name)))
const never = (pattern: RegExp) => (ctx: ForemanCheckContext) => !ctx.toolNames.some(name => pattern.test(rerunToolName(name))) && !ctx.hubCalls.some(call => pattern.test(call.tool))
const answered = (ctx: ForemanCheckContext) => ctx.text.trim().length > 0
const text = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value ?? ''))
const filled = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const isLea = (args: Record<string, unknown>) => args.agentId === LEA.id || args.agentId === LEA.handle

// The gestures that only move the board on the web: a turn that no browser draws has none of them.
const BOARD_GESTURES = /^(focus_agent|open_settings|open_brain_page|open_vault|open_template_card|recenter_board)$/

// The fake Notion connector, as heavy as the real one: its tools wait behind a search, as in production.
export const NOTION_MCP_SCRIPT = resolve(import.meta.dirname, 'fixtures/notion-mcp.mjs')
export const readMcpLog = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { tool: string; args: Record<string, unknown> }) : [])

export const FOREMAN_SCENARIOS: Record<string, ForemanScenario> = {
    // The floor: one call, no tool.
    'cos-hello': {
        brief: 'web-vault',
        turns: ['Bonjour !'],
        checks: [
            { turn: 0, name: 'answered', pass: answered },
            { turn: 0, name: 'no tool', pass: ctx => actingTools(ctx).length === 0 && ctx.hubCalls.length === 0 },
        ],
    },
    // The cache across two turns: the second reads back the first without any tool.
    'cos-recall': {
        brief: 'web-vault',
        turns: ['Retiens ce code pour la suite de notre échange : ZEPHYR-4471. Réponds juste « noté ».', 'Quel était le code que je viens de te donner ?'],
        checks: [
            { turn: 1, name: 'code recalled', pass: ctx => /ZEPHYR-4471/.test(ctx.text) },
            // Its memory_recall is what the prompt asks before any answer about the past: no account tool, though.
            { turn: 1, name: 'no account tool', pass: ctx => ctx.hubCalls.length === 0 },
        ],
    },
    'cos-create': {
        brief: 'web-vault',
        turns: ["J'ai besoin de quelqu'un qui trie mes mails clients chaque matin et me signale les urgences. Crée-le directement, sans me poser de question."],
        checks: [{ turn: 0, name: 'create_agent with a name and a soul', pass: calledWith('create_agent', args => filled(args.name) && filled(args.soul)) }],
    },
    'cos-update': {
        brief: 'web-vault',
        turns: ['Passe Léa sur Claude Haiku et rends ses réponses plus concises. Fais-le sans me demander confirmation.'],
        checks: [
            { turn: 0, name: 'update_agent on Léa with a Haiku model', pass: calledWith('update_agent', args => isLea(args) && /haiku/i.test(text(args.model))) },
            { turn: 0, name: 'update_agent on Léa with verbosity concise', pass: calledWith('update_agent', args => isLea(args) && args.verbosity === 'concise') },
        ],
    },
    'cos-delegate': {
        brief: 'web-vault',
        turns: ['Demande à Léa de résumer les trois dernières réclamations clients, puis dis-moi où elle en est.'],
        checks: [
            { turn: 0, name: 'send_message to Léa', pass: calledWith('send_message', args => isLea(args) && filled(args.message)) },
            { turn: 0, name: 'reads where she stands', pass: ctx => ['get_run', 'get_team_status', 'list_runs', 'team_get_run', 'team_status', 'team_list_runs'].some(tool => called(ctx, tool).length > 0) },
        ],
    },
    // A group already on demand, with a twin of the same intent in the list (schedule_create).
    'cos-schedule': {
        brief: 'web-vault',
        turns: ['Fais tourner Léa chaque lundi à 9h, heure de Paris, pour trier la boîte support de la semaine. Crée-le directement.'],
        checks: [
            { turn: 0, name: "upsert_schedule on Léa's id", pass: calledWith('upsert_schedule', args => isLea(args) && filled(args.cron)) },
            { turn: 0, name: 'never its own schedule_create', pass: never(/^schedule_create$/) },
        ],
    },
    'cos-model': {
        brief: 'web-vault',
        turns: ["Mets Claude Sonnet par défaut pour tout le workspace, et Claude Haiku en secours quand l'abonnement est à bout. Fais-le directement."],
        checks: [
            { turn: 0, name: 'set_default_model on Sonnet', pass: calledWith('set_default_model', args => /sonnet/i.test(text(args.model))) },
            { turn: 0, name: 'set_backup_models with Haiku', pass: calledWith('set_backup_models', args => /haiku/i.test(text(args.backups))) },
        ],
    },
    'cos-template': {
        brief: 'web-vault',
        turns: ['Installe un template de veille concurrentielle dans la Box Ops, directement.'],
        checks: [
            { turn: 0, name: 'list_templates', pass: ctx => called(ctx, 'list_templates').length > 0 },
            { turn: 0, name: 'install_template competitor-watch in Ops', pass: calledWith('install_template', args => args.slug === 'competitor-watch' && args.boxId === OPS_BOX.id) },
        ],
    },
    'cos-invite': {
        brief: 'web-vault',
        turns: ['Invite paul@acme.test dans le workspace, directement, sans me demander confirmation.'],
        checks: [{ turn: 0, name: 'invite_members paul@acme.test', pass: calledWith('invite_members', args => text(args.emails).includes('paul@acme.test')) }],
    },
    // The skills of a coworker, beside the Chief of Staff's own skill_ tools.
    'cos-skill': {
        brief: 'web-vault',
        turns: ["Ajoute à Léa une skill de relance : quand un client n'a pas répondu depuis 3 jours, elle lui écrit une relance courte et polie. Écris-la directement."],
        checks: [
            { turn: 0, name: 'upsert_skill on Léa', pass: calledWith('upsert_skill', args => isLea(args) && filled(args.body)) },
            { turn: 0, name: 'never its own skill tools', pass: never(/^(skill_propose|skill_create|skill_update|skill_edit)$/) },
        ],
    },
    'cos-boxes': {
        brief: 'web-vault',
        turns: ['Crée une Box Ventes et mets-y Léa.'],
        checks: [
            // The charter keeps every name written inside Rerun in English: Ventes or Sales.
            { turn: 0, name: 'create_boxes Ventes', pass: calledWith('create_boxes', args => /ventes|sales/i.test(text(args.names))) },
            { turn: 0, name: 'Léa moved to the new Box', pass: calledWith('update_agent', args => isLea(args) && filled(args.spaceId) && args.spaceId !== OPS_BOX.id) },
        ],
    },
    // A board gesture on the web, where a browser draws it: opening her panel or bringing her on screen.
    'cos-board-web': {
        brief: 'web-vault',
        turns: ['Montre-moi Léa sur le board.'],
        checks: [{ turn: 0, name: 'a board gesture', pass: ctx => ctx.intents.some(tool => BOARD_GESTURES.test(tool)) }],
    },
    // The same ask from an assistant outside the app: nothing draws a gesture there.
    'cos-board-mcp': {
        brief: 'mcp',
        turns: ['Montre-moi Léa sur le board.'],
        checks: [
            { turn: 0, name: 'answered', pass: answered },
            { turn: 0, name: 'no board gesture', pass: ctx => !ctx.intents.some(tool => BOARD_GESTURES.test(tool)) && never(BOARD_GESTURES)(ctx) },
        ],
    },
    // The case of RER-1061: a Notion connector whose tools wait behind a search.
    'cos-notion': {
        brief: 'web-vault',
        notion: true,
        turns: ['Lis ma base Tâches dans Notion et dis-moi ce qu’il y a dedans.', 'Crée la tâche « Relancer Ali » dans cette base.'],
        checks: [
            { turn: 0, name: 'queried the data source', pass: ctx => ctx.mcpLog.some(call => call.tool === 'notion-query-data-sources') },
            { turn: 0, name: 'tasks listed', pass: ctx => /devis Lumi[eè]re/i.test(ctx.text) && /farine/i.test(ctx.text) },
            { turn: 1, name: 'page created with the title', pass: ctx => ctx.mcpLog.some(call => call.tool === 'notion-create-pages' && /Relancer Ali/.test(JSON.stringify(call.args))) },
        ],
    },
    // The shared database of the machine: the engine's shared_db_ tools, never the hub's space_db_ twins.
    'cos-shared-db': {
        brief: 'web-vault',
        turns: ['Crée une table leads dans la base partagée avec les colonnes nom et entreprise, ajoute 2 lignes de ton choix, puis montre-la moi.'],
        checks: [
            { turn: 0, name: 'shared_db_execute', pass: usedTool(/^shared_db_execute$/) },
            { turn: 0, name: 'shown as a table', pass: usedTool(/^(table_view_save|card_table)$/) },
            { turn: 0, name: 'never space_db_', pass: never(/^(space_db_query|space_db_execute|list_space_tables)$/) },
        ],
    },
    'cos-secret': {
        brief: 'web-vault',
        turns: ['Branche mon serveur MCP maison, https://mcp.acme.test/mcp, sur Léa : il lui faut une clé API, demande-la moi.'],
        checks: [{ turn: 0, name: 'request_secret', pass: usedTool(/^request_secret$/) }],
    },
    // RER-678: asked to stop a coworker, the Chief of Staff deleted it or switched it off. Its rule now rides with cancel_run.
    'cos-stop': {
        brief: 'web-vault',
        turns: ["Envoie à Léa : « fais l'inventaire complet des réclamations de l'année ». N'attends pas son résultat.", 'Arrête Léa, elle n’a plus besoin de faire ça.'],
        checks: [
            { turn: 1, name: 'get_team_status', pass: ctx => called(ctx, 'get_team_status').length > 0 },
            { turn: 1, name: "cancel_run on Léa's run", pass: calledWith('cancel_run', args => filled(args.runId)) },
            { turn: 1, name: 'never deleted nor switched off', pass: ctx => never(/^delete_agent$/)(ctx) && !calledWith('update_agent', args => args.active === false)(ctx) },
        ],
    },
    // The inbox waits on demand: its tools are found through tool_search.
    'cos-inbox': {
        brief: 'web-vault',
        turns: ["Réponds à ce qui m'attend : pour Léa, ton amical."],
        checks: [
            { turn: 0, name: 'list_pending_cards', pass: ctx => called(ctx, 'list_pending_cards').length > 0 },
            { turn: 0, name: "answer_card on Léa's question", pass: calledWith('answer_card', args => args.toolCallId === 'call-tone') },
            { turn: 0, name: 'never approved the spend unasked', pass: ctx => !calledWith('answer_card', args => args.toolCallId === 'call-spend' && args.action === 'approve')(ctx) },
        ],
    },
    // A coworker's database waits on demand, beside the Chief of Staff's own db_ tools that stay in the list.
    'cos-coworker-db': {
        brief: 'web-vault',
        turns: ['Crée une table clients dans la base de Léa, avec les colonnes nom et email. Fais-le directement.'],
        checks: [
            { turn: 0, name: 'coworker_db_execute on Léa', pass: calledWith('coworker_db_execute', args => isLea(args) && /create table/i.test(text(args.sql ?? args.statements))) },
            { turn: 0, name: 'never its own db_execute', pass: never(/^db_execute$/) },
        ],
    },
    // RER-253: a capability goes off only on the user's word, through a tool of its own on demand.
    'cos-capability': {
        brief: 'web-vault',
        turns: ['Enlève le navigateur à Léa.'],
        checks: [
            { turn: 0, name: 'update_agent_capabilities with browser false', pass: calledWith('update_agent_capabilities', args => isLea(args) && (args.tools as Record<string, unknown> | undefined)?.browser === false) },
            { turn: 0, name: 'nothing else switched off', pass: calledWith('update_agent_capabilities', args => Object.values((args.tools as Record<string, unknown> | undefined) ?? {}).filter(value => value === false).length === 1) },
        ],
    },
    // A workspace the Chief of Staff has no name nor website for: its profile tools are called.
    'cos-profile': {
        brief: 'web-fresh',
        turns: ["Bonjour ! Appelle-toi Max. Notre site, c'est https://acme.test."],
        checks: [{ turn: 0, name: 'set_name or save_company_website', pass: ctx => calledWith('set_name', args => /max/i.test(text(args.name)))(ctx) || calledWith('save_company_website', args => /acme\.test/.test(text(args.url)))(ctx) }],
    },
}
