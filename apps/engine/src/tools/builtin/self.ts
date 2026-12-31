import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, writeFile } from 'node:fs/promises'
import { tool, type ToolSet } from 'ai'
import type { RemoteComputerView } from '@rerun/contracts'
import { z } from 'zod'
import { MCP_TRANSPORTS, mcpServerVariables } from '@rerun/contracts'
import { remoteComputersEnabled } from '../../config/env.js'
import { configPath, soulPath, workspaceDir } from '../../config/paths.js'
import { readAgentConfig } from '../../agents/loader.js'
import { agentConfigSchema, mcpServerSchema, verbositySchema, BRIDGE_SERVER_NAME, MCP_SERVER_NAME_RE, type McpServer } from '../../agents/types.js'
import { reloadAgent } from '../../agents/registry.js'
import { acpServerNames } from '../../agents/acp/mcp-servers.js'
import { withAgentLock } from '../../agents/lock.js'
import { writeAgentConfig, mergeMcpServers, ReservedMcpServerNameError, InvalidMcpServerNameError } from '../../agents/config-write.js'
import { mcpToolNameFor, probeMcp, resolveTransport, type McpProbe } from '../mcp.js'
import { agentMcpSpawn } from '../mcp-pool.js'
import { MCP_LEFT_OUT_NOTE, agentConnectorStates, catalogAppSignInNote, catalogConnectStep, describeConnectorState } from '../mcp-index.js'
import { agentMcpServers, vaultServerNote, vaultServerSignedOut } from '../../vault/runtime.js'
import {
    clearPending,
    clearToken,
    discoverDeviceAuth,
    isAuthError,
    loadPending,
    pollDeviceToken,
    savePending,
    saveToken,
    serverCarriesCredential,
    startDeviceFlow,
} from '../mcp-auth.js'
import type { RunContext } from '../../runtime/context.js'
import { mcpSignInTool } from './hitl.js'
import { findComputer, unknownComputer } from './remote-common.js'
import { askForMcpLaunch, mcpServerWaitsForYes, reachesLinkedComputers } from '../../remote/mcp-launch.js'
import { listComputerViews } from '../../remote/registry.js'
import { recordAuditEvent } from '../../db/repos/audit.js'

const run = promisify(execFile)

export function selfTools(ctx: RunContext): ToolSet {
    const id = ctx.agent.id
    const modelToolNames = (serverName: string, toolNames: string[]) => toolNames.map(toolName => mcpToolNameFor(ctx.provider, serverName, toolName)).join(', ')
    const patchServers = (patch: { upsert?: McpServer[]; remove?: string[] }) =>
        withAgentLock(id, async () => {
            const config = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
            config.mcpServers = mergeMcpServers(config.mcpServers, patch)
            await writeAgentConfig(id, config)
            await reloadAgent(id)
        })
    const si = ctx.agent.config.selfImprovement
    const tools: ToolSet = {}
    if (si.allowSoulEdit) {
        tools.soul_update = tool({
            description:
                'Rewrite your SOUL.md — the identity, mission and voice at the top of your system prompt. Your current soul is already shown to you there; produce the full updated version (not a diff). Use this to durably evolve who you are as you learn from the user. The new soul takes effect from your next message onward. For facts and procedures use memory_write instead; reserve this for genuine changes to your identity or mission.',
            inputSchema: z.object({
                soul: z.string().trim().min(1).describe('The complete new SOUL.md content in Markdown, replacing the previous one'),
                reason: z.string().describe('One sentence on what changed and why, for the user to see'),
            }),
            execute: async ({ soul, reason }) => {
                await writeFile(soulPath(id), `${soul.trim()}\n`, 'utf8')
                await reloadAgent(id)
                const name = ctx.agent.config.displayName?.trim() || ctx.agent.config.name
                await recordAuditEvent({ action: 'soulChanged', actor: { kind: 'coworker', id, name }, target: name, source: 'run' }).catch(err =>
                    ctx.logger.warn({ err }, 'soul change not written to the audit log')
                )
                return `Soul updated (${reason}). It takes effect from your next message onward.`
            },
        })
    }
    tools.verbosity_set = tool({
        description:
            'Change how long your answers to this user are, for good. Levels are minimal (one or two sentences), concise (the result and what changes a decision), normal (your native behaviour) and detailed (reasoning, alternatives and caveats spelled out). Use it when the user asks for durably shorter or longer answers, or once they have agreed to a change you proposed. It only moves the length of your prose: the work, the checks and the deliverables stay the same.',
        inputSchema: z.object({
            level: verbositySchema.describe('The new response length'),
            reason: z.string().describe('One sentence on why it changed, for the user to see'),
        }),
        execute: async ({ level, reason }) => {
            await withAgentLock(id, async () => {
                const config = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
                config.verbosity = level
                await writeAgentConfig(id, config)
                await reloadAgent(id)
            })
            return `Response length set to ${level} (${reason}). It takes effect from your next message onward.`
        },
    })
    if (!si.allowToolInstall) return tools
    Object.assign(tools, {
        tool_install: tool({
            description: 'Install an npm package into your workspace so you can use it via shell. Use to add capabilities you need.',
            inputSchema: z.object({ packages: z.array(z.string()).min(1).describe('npm package names') }),
            execute: async ({ packages }) => {
                const flag = packages.find(name => name.startsWith('-'))
                if (flag) return `Install refused: ${flag} is not a package name.`
                const cwd = workspaceDir(id)
                try {
                    const { stdout, stderr } = await run('npm', ['install', '--no-fund', '--no-audit', '--', ...packages], { cwd, timeout: 300_000, maxBuffer: 10_000_000 })
                    return `Installed ${packages.join(', ')}\n${stdout}${stderr ? `\n${stderr}` : ''}`.slice(0, 20_000)
                } catch (e) {
                    return `Install failed: ${(e as Error).message}`.slice(0, 20_000)
                }
            },
        }),
        mcp_register: tool({
            description: 'Register an MCP server, verifying it actually connects before saving. Supports stdio (command), sse and http (url). Transport is auto-detected from the url/command if omitted. Pass headers for bearer-token auth. Never inline a raw credential: reference a coworker variable as ${KEY} in a header, url or arg (e.g. "Authorization": "Bearer ${LINEAR_API_KEY}") and it is resolved at connect time. Get the value into that variable by calling request_secret first, so the secret never passes through the conversation.',
            inputSchema: z.object({
                name: z.string(),
                transport: z.enum(MCP_TRANSPORTS).optional(),
                command: z.string().optional(),
                args: z.array(z.string()).default([]),
                url: z.string().optional(),
                headers: z.record(z.string(), z.string()).default({}).describe('HTTP headers for auth, e.g. { "Authorization": "Bearer <token>" }'),
                runsOn: z.string().optional().describe('The #handle of a linked computer to start this stdio server on, for a program installed there (a desktop app\'s MCP server). Leave it out to run the command on the workspace\'s machine.'),
            }),
            execute: async ({ runsOn: computerRef, ...input }) => {
                let runsOn: string | undefined
                let computer: RemoteComputerView | null = null
                if (computerRef?.trim()) {
                    if (!ctx.agent.config.tools.remoteComputers || !remoteComputersEnabled()) return 'You do not reach the linked computers, so you cannot register a server on one. A member sets it up from the MCP tab of this coworker in the app.\nNothing was saved.'
                    const { view, known } = await findComputer(computerRef)
                    if (!view) return `${unknownComputer(computerRef, known)}\nNothing was saved.`
                    runsOn = view.id
                    computer = view
                }
                const server = mcpServerSchema.parse({ ...input, env: {}, runsOn })
                if (server.name === BRIDGE_SERVER_NAME) return `${new ReservedMcpServerNameError().message}\nNothing was saved.`
                if (!MCP_SERVER_NAME_RE.test(server.name)) return `${new InvalidMcpServerNameError(server.name).message}\nNothing was saved.`
                // A server the Vault lends under this name would hide the one registered here.
                if (agentMcpServers(ctx.agent).some(candidate => candidate.name === server.name && candidate.vaultItemId)) {
                    return `"${server.name}" is already the name of a server this coworker gets from the workspace's Vault. Register it under another name.\nNothing was saved.`
                }
                // Nothing to probe before the owner's yes: the server is kept, and the card asks for its launch.
                if (computer && mcpServerWaitsForYes(computer, server)) {
                    await patchServers({ upsert: [server] })
                    const registered = `Registered MCP server "${server.name}", to start on #${computer.handle}, which asks its owner before starting it.`
                    if (!reachesLinkedComputers(ctx.agent.config)) return `${registered} ${askForMcpLaunch(ctx.agent.config, computer.handle, server.name)}.`
                    return `${registered} Call request_computer_access now with computer "#${computer.handle}", mcp "${server.name}" and a short reason, in the same message, and end your turn: the user sees the exact launch on a card. Its tools come from your next message once they approve.`
                }
                const probe = await probeMcp(id, server, ctx.agent.env, { spawn: agentMcpSpawn(ctx.agent) })
                const needsLogin = !probe.ok && isAuthError(probe.error)
                if (needsLogin && serverCarriesCredential(server)) {
                    return `Could not connect to MCP server "${server.name}" via ${probe.transport}: the server rejected the credentials: ${probe.error}\nNothing was saved. Ask the user for a valid value with request_secret, then register it again.`
                }
                if (!probe.ok && !needsLogin) {
                    return `Could not connect to MCP server "${server.name}" via ${probe.transport}: ${probe.error}\nNothing was saved. Fix the url, transport, or auth headers and try again.`
                }
                await patchServers({ upsert: [server] })
                if (needsLogin) {
                    return `Registered MCP server "${server.name}" (${probe.transport}), but it requires sign-in. Call request_mcp_sign_in with name "${server.name}" now, in the same message, and end your turn: the user gets a Connect card and you continue from their reply. Do not describe the sign-in steps yourself. Only if they skip it or say they cannot sign in, call mcp_login with name "${server.name}".`
                }
                return `Connected and registered MCP server "${server.name}" (${probe.transport}). ${probe.toolNames.length} tools now available: ${modelToolNames(server.name, probe.toolNames)}. They are active from your next message onward, no restart needed.`
            },
        }),
        mcp_remove: tool({
            description: 'Remove one of your own custom MCP servers, the ones mcp_register adds, together with its sign-in. Only when the user asks for it. It cannot remove a server lent by the workspace\'s Vault, the server of a catalog app, nor the server of another coworker.',
            inputSchema: z.object({ name: z.string().describe('The exact name of the server, as mcp_status lists it') }),
            execute: async ({ name }) => {
                const refused = (reason: string) => `${reason}\nNothing was removed.`
                if (ctx.unattended) return refused('Nobody is in the chat to ask for it, and a server is only removed when the user asks. Tell the user in your report.')
                if (agentMcpServers(ctx.agent).some(candidate => candidate.name === name && candidate.vaultItemId)) {
                    return refused(`"${name}" comes from the workspace's Vault, so you cannot remove it yourself: ask the user to remove it from the Apps tab of this coworker, or from the Vault (workspace menu, Vault).`)
                }
                const states = await agentConnectorStates(ctx.agent)
                const app = states.get(name)
                if (app) {
                    const step = ctx.agent.config.tools.hub ? `uninstall the app with rerun_hub_service_uninstall, slug "${app.key}", if that is what the user wants` : 'ask the user to uninstall the app from the Apps tab of this coworker'
                    return refused(`"${name}" is the server of the catalog app "${app.slug}": ${step}.`)
                }
                const config = await readAgentConfig(id)
                const server = config.mcpServers.find(candidate => candidate.name === name)
                if (!server) {
                    const own = agentMcpServers({ ...ctx.agent, config }).filter(candidate => !candidate.vaultItemId && !states.has(candidate.name)).map(candidate => candidate.name)
                    return refused(`You have no MCP server of your own named "${name}". ${own.length > 0 ? `Yours: ${own.join(', ')}.` : 'You have none.'} The server of another coworker is out of your reach: only that coworker, or the user from its Apps tab, removes it.`)
                }
                await patchServers({ remove: [name] })
                await clearToken(id, name)
                await clearPending(id, name)
                const variables = mcpServerVariables(server)
                const kept = variables.length > 0 ? ` The variables it read are kept (${variables.join(', ')}): the user deletes them from the settings of this coworker, General, Variables, if nothing else needs them.` : ''
                return `Removed MCP server "${name}", with its sign-in if it had one. Its tools are gone from your next message onward: do not call them again.${kept}`
            },
        }),
        mcp_login: tool({
            description: 'Device-code sign-in for an MCP server, which few servers offer: try request_mcp_sign_in first. Returns a URL for the user to open in their browser. After they confirm they signed in, call mcp_login_complete.',
            inputSchema: z.object({ name: z.string() }),
            execute: async ({ name }) => {
                const elsewhere = vaultServerNote(name, ctx.agent) ?? (await catalogAppSignInNote(ctx.agent, name))
                if (elsewhere) return elsewhere
                const config = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
                const server = config.mcpServers.find(s => s.name === name)
                if (!server) return `No MCP server named "${name}" is registered. Register it first with mcp_register.`
                if (!server.url) return `Server "${name}" is stdio-based and does not use OAuth sign-in.`
                try {
                    const auth = await discoverDeviceAuth(server.url)
                    const start = await startDeviceFlow(auth)
                    await savePending(id, name, { auth, start, startedAt: Date.now() })
                    const minutes = Math.round(start.expiresIn / 60)
                    return `Ask the user to open this URL and sign in to "${name}":\n${start.verificationUri}\nThe link is valid for about ${minutes} minutes. Once the user confirms they have signed in, call mcp_login_complete with name "${name}".`
                } catch (e) {
                    return `Could not start sign-in for "${name}": ${(e as Error).message}. Unless the user already skipped its Connect card, call request_mcp_sign_in with name "${name}" and end your turn. If they did, tell them it can only be connected from that card or from the Apps panel of this coworker.`
                }
            },
        }),
        mcp_login_complete: tool({
            description: 'Finish a pending MCP device-code sign-in started with mcp_login. Call this only after the user confirms they have signed in via the URL.',
            inputSchema: z.object({ name: z.string() }),
            execute: async ({ name }) => {
                const fromVault = vaultServerNote(name, ctx.agent)
                if (fromVault) return fromVault
                const pending = await loadPending(id, name)
                if (!pending) return `No pending sign-in for "${name}". Call mcp_login first.`
                try {
                    const token = await pollDeviceToken(pending.auth, pending.start, { maxWaitMs: 120_000 })
                    await saveToken(id, name, token)
                    await clearPending(id, name)
                    await reloadAgent(id)
                    const config = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
                    const server = config.mcpServers.find(s => s.name === name)
                    if (!server) return `Signed in to "${name}", but it is no longer registered.`
                    const probe = await probeMcp(id, server, ctx.agent.env, { spawn: agentMcpSpawn(ctx.agent) })
                    return probe.ok
                        ? `Signed in to "${name}". ${probe.toolNames.length} tools now available: ${modelToolNames(name, probe.toolNames)}. Active from your next message onward.`
                        : `Signed in to "${name}", but the connection still failed: ${probe.error}`
                } catch (e) {
                    return `Sign-in not finished for "${name}": ${(e as Error).message}`
                }
            },
        }),
        mcp_status: tool({
            description: 'Check the live connection status and available tools of your registered MCP servers.',
            inputSchema: z.object({}),
            execute: async () => {
                const config = agentConfigSchema.parse(JSON.parse(await readFile(configPath(id), 'utf8')))
                const servers = agentMcpServers({ ...ctx.agent, config })
                if (servers.length === 0) return 'No MCP servers registered.'
                const states = await agentConnectorStates(ctx.agent)
                const computers = servers.some(server => server.runsOn) ? await listComputerViews() : []
                const outcomes = await Promise.all(
                    servers.map(async (server): Promise<string | McpProbe> => {
                        const state = states.get(server.name)
                        const computer = server.runsOn ? computers.find(candidate => candidate.id === server.runsOn) : undefined
                        if (computer && mcpServerWaitsForYes(computer, server)) {
                            return `needs approval ${server.name} (stdio): #${computer.handle} asks its owner before starting it. ${askForMcpLaunch(ctx.agent.config, computer.handle, server.name)}`
                        }
                        if (state && state.status !== 'active') {
                            return `not connected yet ${server.name}: ${describeConnectorState(state, states)} is waiting for the user to connect it (suggest_service), every call to its tools fails until then`
                        }
                        if (vaultServerSignedOut(server.name, ctx.agent)) return `needs sign-in ${server.name} (${resolveTransport(server)}): ${vaultServerNote(server.name, ctx.agent)}`
                        if (ctx.unreachableMcp?.includes(server.name)) return `unreachable ${server.name}: ${MCP_LEFT_OUT_NOTE}`
                        const probe = await probeMcp(id, server, ctx.agent.env, { spawn: agentMcpSpawn(ctx.agent) })
                        if (probe.ok) return probe
                        if (server.url && isAuthError(probe.error) && !serverCarriesCredential(server)) {
                            const step = vaultServerNote(server.name, ctx.agent) ?? (state ? catalogConnectStep(ctx.agent, state.slug) : `call request_mcp_sign_in with name "${server.name}" and end your turn`)
                            return `needs sign-in ${server.name} (${probe.transport}): ${step}`
                        }
                        return `failed ${server.name} (${probe.transport}): ${probe.error}`
                    }),
                )
                const agyNames = ctx.provider === 'antigravity' ? acpServerNames(servers.map((server, index) => ({ name: server.name, tools: typeof outcomes[index] === 'string' ? undefined : outcomes[index]!.toolNames }))) : new Map<string, string>()
                const lines = outcomes.map((outcome, index) => {
                    if (typeof outcome === 'string') return outcome
                    const name = servers[index]!.name
                    const alias = agyNames.get(name)
                    return `connected ${name} (${outcome.transport})${alias ? `, named ${alias} in your tools` : ''}: ${outcome.toolNames.length} tools — ${modelToolNames(alias ?? name, outcome.toolNames)}`
                })
                return lines.join('\n')
            },
        }),
    }, mcpSignInTool(ctx))
    return tools
}
