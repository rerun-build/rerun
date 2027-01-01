import { latestVersion } from '../db/ladder.js'
import { forgetStoreCaches, stepIo } from './step-io.js'
import { baseline } from './steps/01-baseline.js'
import { boxPlan } from './steps/02-box-plan.js'
import { mcpPackages } from './steps/03-mcp-packages.js'
import { secretFileModes } from './steps/04-secret-file-modes.js'
import { vault } from './steps/05-vault.js'
import { vaultAdopt } from './steps/06-vault-adopt.js'
import { gpt62Models } from './steps/07-gpt-6-2-models.js'
import { remoteComputers } from './steps/08-remote-computers.js'
import { brainSkills } from './steps/09-brain-skills.js'
import { boxBrand } from './steps/10-box-brand.js'
import { mcpCredentials } from './steps/11-mcp-credentials.js'
import { boxRoutes } from './steps/12-box-routes.js'
import { gpt63Models } from './steps/13-gpt-6-3-models.js'
import { gemini4Models } from './steps/14-gemini-4-models.js'
import { geminiHeliumModel } from './steps/15-gemini-helium.js'
import { claude56Models } from './steps/16-claude-5-6-models.js'
import { geminiHeliumApiModel } from './steps/17-gemini-helium-api.js'
import { soundChatOnly } from './steps/18-sound-chat-only.js'
import { remoteComputersSigned } from './steps/19-remote-computers-signed.js'
import { spaceRoutes } from './steps/20-space-routes.js'
import { healthData } from './steps/21-health-data.js'
import { publishedFiles } from './steps/22-published-files.js'
import { taughtTasks } from './steps/23-taught-tasks.js'

// One change to the layout of the data-dir: a file or folder moved, renamed, rewritten, or a schema
// change of `rerun.db`. A shipped step is never edited nor removed, because an archived data-dir may
// come back from before it. `up` must be re-runnable: a crash between the step and the version write
// replays it on the next boot. Per-agent `system.db` and `shared.db` carry their own ladders. The bodies
// are frozen in `steps/`, which never imports the engine's live code (see `steps/io.ts`).
export type DataDirMigration = { version: number; id: string; up: () => Promise<void> }

export const DATA_DIR_MIGRATIONS: DataDirMigration[] = [
    {
        // Everything that existed before the ladder, each piece already idempotent, so a folder that
        // has none of it and one that has all of it both land here safely.
        version: 1,
        id: 'baseline',
        up: async () => {
            await baseline(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // The plan the hub pushes, written out explicitly for a box that has not heard from it yet.
        // Unrestricted, which is what an engine reads when the file is missing, so a box restored
        // from before this step keeps running whatever its agents asked for until the hub says so.
        version: 2,
        id: 'box-plan',
        up: () => boxPlan(stepIo()),
    },
    {
        // Where the MCP packages an agent launches with `npx` are installed once. An engine from
        // before this step never reads it, and one after it fills it on its own.
        version: 3,
        id: 'mcp-packages',
        up: () => mcpPackages(stepIo()),
    },
    {
        // `config.json` (MCP server headers and env) and `mcp/*.json` (OAuth tokens, pending device
        // sign-ins) were written with the default mode, readable by every uid on the box. New writes
        // are 0600 since this step; the files already there are brought to the same mode here.
        version: 4,
        id: 'secret-file-modes',
        up: () => secretFileModes(stepIo()),
    },
    {
        // The workspace's Vault: accounts and secrets held once on the box and attached to the
        // coworkers that use them. Created empty; an engine from before this step never reads it, so
        // a rollback leaves every coworker on the connectors in its own folder.
        version: 5,
        id: 'vault',
        up: () => vault(stepIo()),
    },
    {
        // Every catalog app a coworker installed in its own folder becomes an item of the Vault
        // attached to it, its keys and tokens copied. Nothing is removed from the coworker's folder:
        // an engine from before the Vault, put back in place, finds every account where it left it.
        // The boot of the engine runs the same adoption again for what was written there since.
        version: 6,
        id: 'vault-adopt',
        up: async () => {
            await vaultAdopt(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // GPT-6.2 Astra and Sol (17/11/2026), switched on for the ChatGPT, OpenAI and OpenRouter
        // connections that already exist, as a new connection has them. The ids are written out
        // rather than read from today's defaults, so a data-dir restored later gets exactly these.
        version: 7,
        id: 'gpt-6-2-models',
        up: async () => {
            await gpt62Models(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // The computers linked to the workspace and their rules, written empty. An engine from before
        // this step never reads it; one after it fills it as computers connect.
        version: 8,
        id: 'remote-computers',
        up: () => remoteComputers(stepIo()),
    },
    {
        // The skills of the Brain, shared by every coworker of the box, created empty. An engine from
        // before this step never reads it, so its coworkers keep exactly the skills of their own folder.
        version: 9,
        id: 'brain-skills',
        up: () => brainSkills(stepIo()),
    },
    {
        // The brand the machine runs under, Rerun until the hub says otherwise. An engine from before
        // this step never reads it, and one after it keeps there what the hub answered last.
        version: 10,
        id: 'box-brand',
        up: () => boxBrand(stepIo()),
    },
    {
        // The credential files of the MCP servers that read a variable as `${file:VAR}`, created
        // empty and closed to anyone but the engine. An engine from before this step never reads it.
        version: 11,
        id: 'mcp-credentials',
        up: () => mcpCredentials(stepIo()),
    },
    {
        // The workspace's Smart routing, switched off with no route. An engine from before this step
        // never reads it, and one after it keeps there the routes the workspace set.
        version: 12,
        id: 'box-routes',
        up: () => boxRoutes(stepIo()),
    },
    {
        // GPT-6.3 Astra (11/12/2026), switched on for the ChatGPT, OpenAI and OpenRouter connections
        // that already exist, as a new connection has it. The ids are written out rather than read
        // from today's defaults, so a data-dir restored later gets exactly these.
        version: 13,
        id: 'gpt-6-3-models',
        up: async () => {
            await gpt63Models(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // Gemini 4 Neon and Gemini 4 Hydrogen (15/12/2026), switched on for the Google connections that
        // already exist, as a new connection has them. The ids are written out rather than read from
        // today's defaults, so a data-dir restored later gets exactly these.
        version: 14,
        id: 'gemini-4-models',
        up: async () => {
            await gemini4Models(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // Gemini Helium (18/12/2026), switched on for the Google AI (Antigravity) connections that
        // already exist, as a new connection has it. The id is written out rather than read from
        // today's defaults, so a data-dir restored later gets exactly this one.
        version: 15,
        id: 'gemini-helium',
        up: async () => {
            await geminiHeliumModel(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // Claude Opus 5.6 and Sonnet 5.6 (21/12/2026), switched on for the Anthropic, Claude subscription and
        // OpenRouter connections that already exist, as a new connection has them. The ids are written out
        // rather than read from today's defaults, so a data-dir restored later gets exactly these.
        version: 16,
        id: 'claude-5-6-models',
        up: async () => {
            await claude56Models(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // Gemini Helium (18/12/2026), switched on for the Google API key and OpenRouter connections that
        // already exist, as a new connection has it: step 15 gave it to the Google AI plan only, and the
        // hub's sweep never offers a model that was out before its first run (RER-1695). The ids are
        // written out rather than read from today's defaults, so a data-dir restored later gets exactly these.
        version: 17,
        id: 'gemini-helium-api',
        up: async () => {
            await geminiHeliumApiModel(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // Sound (26/12/2026), on by default, written off for the coworkers already on the Chat only
        // preset, as the preset writes it now. An engine from before this step reads the key as unknown
        // and leaves it be.
        version: 18,
        id: 'sound-chat-only',
        up: async () => {
            await soundChatOnly(stepIo())
            forgetStoreCaches()
        },
    },
    {
        // The linked computers written before the engine signed them (RER-1785), signed once as they are:
        // otherwise every one would be read with its settings locked and lose them on its next write. An
        // engine from before this step drops the signature as an unknown field.
        version: 19,
        id: 'remote-computers-signed',
        up: () => remoteComputersSigned(stepIo()),
    },
    {
        // The Smart routing routes of each Box, none at first: every Box follows the workspace's routes.
        // An engine from before this step never reads the file.
        version: 20,
        id: 'space-routes',
        up: () => spaceRoutes(stepIo()),
    },
    {
        // What people's phones share of their health, one sealed file each, none at first. An engine from
        // before this step never reads the folder.
        version: 21,
        id: 'health-data',
        up: () => healthData(stepIo()),
    },
    {
        // The published version of each coworker's pages and files, kept on the machine. Empty at first:
        // what was published before is brought over by the hub. An engine from before this step never
        // reads the folder.
        version: 22,
        id: 'published-files',
        up: () => publishedFiles(stepIo()),
    },
    {
        // The tasks people show a coworker on its screen, one file each, none at first. An engine from
        // before this step never reads the folder.
        version: 23,
        id: 'taught-tasks',
        up: () => taughtTasks(stepIo()),
    },
]

export const DATA_DIR_VERSION = latestVersion(DATA_DIR_MIGRATIONS)
