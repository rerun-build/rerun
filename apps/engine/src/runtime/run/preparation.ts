import { wrapLanguageModel, type ModelMessage, type UIMessageStreamWriter } from 'ai'
import { existsSync } from 'node:fs'
import { bestEffort, effortFor, parseThreadNote, RERUN_CONNECTION_ID, visibleText, type MessageAuthor, type PromptCacheTtl, type Provider } from '@rerun/contracts'
import type { RunModel } from '../../agents/availability.js'
import { announceSignedOut, hasBackups, servedRunModel, switchOpeningTurn, triedModelKey } from '../../agents/backups.js'
import { cliThreadToResume } from '../../agents/cli-threads.js'
import { providerRuntime } from '../../agents/provider-registry.js'
import { applyCaching, unattendedCacheKey } from '../../agents/caching.js'
import { chatCacheTtl, pausedLong } from '../../agents/chat-cache-ttl.js'
import { resolveModel, type ModelOverride } from '../../agents/providers.js'
import { requestProviderOptions, runEffort } from '../../agents/reasoning.js'
import { CALL_EFFORT } from '../call/call-session.js'
import { answeringModel } from '../../agents/rerun-upstream.js'
import { behaviourOf } from '../../agents/opencode.js'
import { agentDir } from '../../config/paths.js'
import { buildSystemPrompt, memberInstructionsBlock, recallMemories, recallSection, systemPromptText } from '../../agents/systemPrompt.js'
import { turnOrder } from '../../agents/turn-order.js'
import type { LoadedAgent } from '../../agents/types.js'
import { refreshBrand } from '../../brand/brand.js'
import { ensureCliAuth } from '../../connections/cli-auth.js'
import type { LoadedConnection } from '../../connections/types.js'
import { listAgentIndex, setAgentStatus } from '../../db/repos/agents.js'
import { getLatestCheckpoint } from '../../db/repos/checkpoints.js'
import { lastMessage, lastMessageId, lastProviderSwitch, listSessionAuthorIds } from '../../db/repos/messages.js'
import { readMemberInstructions } from '../../db/repos/members.js'
import { addRunCost, listRunsByAgent, setRunContext } from '../../db/repos/runs.js'
import type { MessageRow } from '../../db/schema.js'
import { logger } from '../../lib/logger.js'
import { guardText } from '../../security/guard.js'
import { callTargetsOf, withForeman } from '../../tools/builtin/call-agent.js'
import { instructingMember } from '../../tools/builtin/member-instructions.js'
import { sentToolNames } from '../../tools/held-search.js'
import { HostBreaker } from '../../tools/host-breaker.js'
import { prepareMcpServer } from '../../tools/mcp.js'
import { MCP_TOOL_CALL_OPTIONS } from '../../tools/mcp-pool.js'
import { serveRelaysOverHttp, withPooledRelays } from '../../tools/mcp-relay.js'
import { readingRunServers } from '../../tools/read-only.js'
import { askingRunServers, askingServers } from '../../tools/ask-before-writing.js'
import { toolPayloadChars } from '../../tools/payload.js'
import { buildTools } from '../../tools/registry.js'
import { heldToolsOf, toolWire } from '../../tools/tool-search.js'
import { heldCallMiddleware } from '../../tools/held-wire.js'
import { mcpWire } from '../../tools/mcp-wire.js'
import { agentMcpServers } from '../../vault/runtime.js'
import { compactIdleConversation, prepareRunHistory, summarizesFromCache } from '../compaction/compact.js'
import { repairToolPairs, withToolResultsInToolMessages } from '../compaction/repair.js'
import type { LastCall } from '../compaction/summary-from-cache.js'
import { cachesBriefly, keepsSetupPrivate, mayReact, offersTeamRequests, personOf, routineInConversation, routineOf, runsUnattended, runsWithoutBackups, type PartialResult, type RunContext, type RunTrigger, type SkillProposalNotice } from '../context.js'
import { isSharedConversation } from '../message-authors.js'
import { createScreenBudget } from '../screen-budget.js'
import type { AttemptState } from './state.js'

// What an attempt is started with, and keeps as it is from start to end.
type AttemptSetup = {
    baseAgent: LoadedAgent
    sessionId: string
    runId: string
    userText: string
    override: ModelOverride | undefined
    trigger: RunTrigger
    author: MessageAuthor | undefined
    writer: UIMessageStreamWriter | undefined
    // The model a backup takes the turn over on, picked by the attempt that hit the limit.
    handedTo: RunModel | undefined
    // A backup taking over and a run back from its pause carry on a turn already stored.
    continuing: boolean
    readOnly: boolean
    // The connections the run has tried so far, backups included.
    tried: Set<string>
    // The connection:model pairs the run already ran on, which a model that failed skips.
    triedModels: Set<string>
    attemptSignal: AbortSignal
    partialResults: PartialResult[]
    skillProposals: SkillProposalNotice[]
    // An effort picked for the turn (a routine's, a trigger's, a chat pick) follows it to a backup,
    // where `runEffort` brings it down to what that model takes.
    onBackup: (to: RunModel) => ModelOverride
}

function storedTurnText(row: MessageRow): string {
    return visibleText(JSON.parse(row.contentJson), '')
}

// The user's turn is stored before the model is called and stays there when the call fails with
// nothing said: Retry sends the same text again, which would then reach the model twice. The row is
// left out of the history and replaced only when the new turn is stored, so a retry that fails while
// it prepares still leaves the message in the conversation.
async function unansweredRepeatId(agentId: string, sessionId: string, userText: string, author: MessageAuthor | undefined): Promise<string | undefined> {
    const last = await lastMessage(agentId, sessionId)
    if (!last || last.role !== 'user' || storedTurnText(last) !== userText || last.authorId !== (author?.id ?? null)) return undefined
    const checkpoint = await getLatestCheckpoint(agentId, sessionId)
    if (checkpoint && last.createdAt <= checkpoint.throughCreatedAt) return undefined
    return last.id
}

// A subscription already out, or signed out, sends the turn straight to a backup, and the conversation
// says so once; a turn served again by the subscription it had left says it is back. An account signed
// out outside a run (a refresh its provider refused) is first heard of here.
async function servedOpening(state: AttemptState, { baseAgent, override, sessionId, trigger, onBackup }: AttemptSetup): Promise<RunModel> {
    const backups = !runsWithoutBackups(trigger)
    const { served, asked, askedOut } = await servedRunModel(baseAgent, override, { retry: true, backups })
    if (served !== asked) state.runOverride = onBackup(served)
    if (served !== asked && askedOut === 'signedOut') announceSignedOut(asked)
    if (served !== asked || (backups && (await hasBackups(baseAgent.config.backups)))) {
        const last = await lastProviderSwitch(baseAgent.id, sessionId).catch(() => null)
        state.standingSwitch = last
        state.providerSwitch = switchOpeningTurn(asked, served, last, askedOut)
        if (state.providerSwitch) state.unstoredSwitches.push(state.providerSwitch)
    }
    return served
}

// Only a Claude model keeps a conversation in its cache for an hour (`agents/caching.ts`): an OpenAI or a
// Gemini cache lives minutes, and a summary taken on its edge would read the conversation at full price.
function cachesForAnHour(provider: Provider, model: string, answering: string, connection: LoadedConnection | null): boolean {
    return summarizesFromCache(provider) && (behaviourOf(provider, model, connection) === 'anthropic' || /^(anthropic\/)?claude-/.test(answering))
}

// A person in the chat: the tail lives five minutes until the conversation shows a longer pause.
async function chatTurnCacheTtl(agentId: string, sessionId: string): Promise<PromptCacheTtl> {
    const runs = await listRunsByAgent(agentId, { sessionId, limit: 50 }).catch(() => [])
    return chatCacheTtl(agentId, sessionId, pausedLong(runs))
}

// Everything a turn needs before the model is called: the model and the connection it bills, the
// tools, the MCP servers and their relays, the prompt and the history. Whatever has to be closed at
// the end of the run lands in `state` as soon as it exists, so a preparation that throws half way
// is still torn down.
export async function prepareRun(state: AttemptState, setup: AttemptSetup) {
    const { baseAgent, sessionId, runId, userText, trigger, author, writer, continuing, readOnly, attemptSignal } = setup
    // The recall waits on the hub's embedding: it runs alongside the whole preparation rather
    // than after it. It never rejects, a failed search only means no memories this turn.
    // A backup carrying on a turn finds it stored already, recalled memories included.
    const memoriesP = continuing ? Promise.resolve([]) : recallMemories(baseAgent, userText)
    // An override can name a different box connection than the agent's default, so the run works
    // off a view of the agent bound to the connection it will actually bill. The connection object
    // itself stays the shared instance, so a token refreshed here is refreshed for everyone.
    const resolved = setup.handedTo ?? (await servedOpening(state, setup))
    const { connection, provider, model } = resolved
    state.connection = connection
    state.provider = provider
    state.model = model
    const runtime = providerRuntime(provider)
    if (connection) {
        setup.tried.add(connection.id)
        setup.triedModels.add(triedModelKey(connection.id, model))
    }
    const preparedSince = Date.now()
    const [answering] = await Promise.all([answeringModel(provider, model), refreshBrand()])
    const cachedForAnHour = cachesForAnHour(provider, model, answering, resolved.connection)
    // Only where the engine chooses the lifetime of a Claude cache: a CLI and an OpenAI model keep their own.
    const promptCacheTtl = cachesBriefly(trigger) ? '5m' : trigger.source === 'chat' && cachedForAnHour ? await chatTurnCacheTtl(baseAgent.id, sessionId) : undefined
    const person = personOf(trigger)
    const agent: LoadedAgent = { ...baseAgent, resolved, runClass: runsUnattended(trigger) ? 'background' : 'interactive', runSessionId: sessionId, ...(promptCacheTtl ? { promptCacheTtl } : {}), ...(trigger.source === 'chat' && trigger.hubToken ? { hubToken: trigger.hubToken } : {}), ...(person?.brainReader ? { personId: person.brainReader.id } : {}) }
    state.agent = agent
    const order = turnOrder(provider, answering)
    const callableAgentIds = person?.callableAgentIds
    const permissions = person?.permissions ? new Set(person.permissions) : undefined
    // A call answers fast on the coworker's own model: at the lowest effort it takes, whatever its own.
    const effort = (trigger.source === 'chat' && trigger.call ? effortFor(provider, model, CALL_EFFORT) : null) ?? runEffort(baseAgent, state.runOverride, provider, model)
    const openedByNote = parseThreadNote(userText) !== null
    const ctx: RunContext = { agent, sessionId, logger, provider, model, effort, turnOrder: order, author, writer, abortSignal: attemptSignal, callTargets: [], callableAgentIds, permissions, brainPerson: person?.brainReader, privateSetup: keepsSetupPrivate(trigger), hostBreaker: new HostBreaker(), partialResults: setup.partialResults, skillProposals: setup.skillProposals, unattended: runsUnattended(trigger), inConversation: trigger.source === 'schedule' && trigger.inConversation === true, readOnly, routine: routineOf(trigger), noteNothingNew: routineInConversation(trigger) ? () => void (state.nothingNew = true) : undefined, noteReaction: mayReact(trigger) && !openedByNote ? emoji => void (state.reactedWith = emoji) : undefined, onCall: trigger.source === 'chat' && trigger.call !== undefined, called: trigger.source === 'chat' && trigger.calledBy !== undefined, openedByNote, calledBy: trigger.source === 'chat' ? trigger.calledBy : undefined, withoutBackups: runsWithoutBackups(trigger), callEndedFrom: trigger.source === 'call_end' && trigger.failed ? trigger.coworker : undefined, callChain: trigger.source === 'call_end' ? trigger.chain : undefined, inGeneral: (trigger.source === 'chat' || trigger.source === 'call_end') && trigger.general === true, teamRequests: offersTeamRequests(trigger), healthCard: trigger.source === 'chat' && trigger.healthCard === true, screenBudget: createScreenBudget(provider) }

    ctx.runId = runId
    // A wake of a call names the end of the call it reports: it is delivered once (`call-end-wake.ts`).
    const triggerSlug = 'slug' in trigger ? trigger.slug : trigger.source === 'call_end' ? (trigger.endKey ?? null) : null
    bestEffort(setRunContext(agent.id, runId, { provider, model, triggerSource: trigger.source, triggerSlug, routeJson: state.route ? JSON.stringify(state.route) : null }), 'storing the run context failed', { agent: agent.id, run: runId })

    const instructing = setup.handedTo ? undefined : instructingMember(ctx)
    const memberInstructionsP = instructing
        ? readMemberInstructions(instructing.id).then(memberInstructionsBlock, err => {
              logger.warn({ err, agent: agent.id }, 'reading the member instructions failed')
              return ''
          })
        : Promise.resolve('')

    const callTargetsP = agent.config.tools.callAgent ? listAgentIndex().then(idx => callTargetsOf(withForeman(idx), agent.id, callableAgentIds)) : Promise.resolve([])
    const toolsP = callTargetsP.then(callTargets => {
        ctx.callTargets = callTargets
        return buildTools(ctx)
    })
    // A check-in hands a CLI none of the servers it would start on its own: only the bridged tools.
    const declaredMcp = runtime.cli && !readOnly ? agentMcpServers(agent) : []
    const preparedP = Promise.all(declaredMcp.map(s => prepareMcpServer(agent.id, s, agent.env, agent.hubAgentId)))
    // Both CLIs reach their servers through the engine's connections, whose relay cuts and saves a
    // long result (RER-587: Codex dialing them itself never saved one). Claude takes the relay in
    // process, Codex over loopback HTTP, which closes with the run even when it ends before the
    // servers are reached. A call Codex makes on the relay stops with the run.
    // On a call, the CLI keeps the relays its first turn handed it: a turn stopped there (the caller
    // cutting in) must not end the tool calls of the turns after it.
    const relaySignal = runtime.cli && trigger.source === 'chat' && trigger.call ? undefined : attemptSignal
    const pooledRelaysP =
        runtime.mcpRelay !== 'none'
            ? preparedP
                  .then(servers => withPooledRelays(agent, servers, guardText({ caller: agent, signal: relaySignal }), declaredMcp))
                  .then(pooled => {
                      ctx.unreachableMcp = pooled.leftOut
                      return pooled.servers
                  })
            : preparedP
    // A pool that failed fails the run through `mcpServersP`: the prompt does not fail for it too.
    const poolSettledP = pooledRelaysP.catch(() => undefined)
    const readingP = agent.config.readOnly ? pooledRelaysP.then(readingRunServers) : pooledRelaysP
    const relayedP = readingP.then(servers => askingRunServers(servers, askingServers(declaredMcp), ctx))
    const httpRelaysP = runtime.mcpRelay === 'loopback-http' ? relayedP.then(servers => serveRelaysOverHttp(servers, { ...MCP_TOOL_CALL_OPTIONS, signal: relaySignal })) : undefined
    if (httpRelaysP) state.closeRelays = () => httpRelaysP.then(relays => relays.close(), () => {})
    const mcpServersP = httpRelaysP ? httpRelaysP.then(relays => relays.servers) : relayedP
    const cliAuthP = ensureCliAuth(provider, connection)
    state.cliAuthP = cliAuthP
    // Read at the end of the preparation: one that fails before then fails the run there. Left rejected
    // meanwhile, Node would take it for an error nobody handles and stop the engine.
    const readyP = Promise.all([memoriesP, mcpServersP, cliAuthP]).then(
        values => ({ values }),
        (error: unknown) => ({ error })
    )

    void setAgentStatus(agent.id, 'busy').catch(err => logger.warn({ err, agent: agent.id }, 'setAgentStatus busy failed'))

    const system = await buildSystemPrompt(
        agent,
        trigger,
        provider,
        order,
        // Set by the relays of a CLI, or by `buildTools` for a provider the engine drives itself.
        Promise.all([toolsP, poolSettledP]).then(([built]) => ({ mcp: built.heldBackMcp, tools: built.heldBackTools, callAgent: Object.hasOwn(built.tools, 'call_agent'), unreachableMcp: ctx.unreachableMcp }))
    )
    // In a conversation the state of the workspace rides in the turn, so a change to it never moves
    // the start of the requests. A run nobody waits on opens a session of its own and is its only
    // run (a call that carries on a thread is a turn of it, see `cachesBriefly`): its state stays in the system prompt, where the next run of the coworker reads it back
    // from the cache (a routine run cost 9 % more with it in the turn, 06/12/2026).
    const stateInSystem = cachesBriefly(trigger)
    const sentSystem = stateInSystem ? system : { stable: system.stable, volatile: '' }
    const systemText = systemPromptText(sentSystem)

    const pastAuthorIds = await listSessionAuthorIds(agent.id, sessionId).catch(() => [])
    const shared = isSharedConversation(author ? [...pastAuthorIds, author.id] : pastAuthorIds)

    // The tools come first: their schemas ride along on every step, so the compaction threshold
    // has to count them with the history. The tools held back are not sent, so not counted.
    const built = await toolsP
    state.closeTools = built.close
    const { tools, heldBackMcp, heldBackTools } = built
    // The same list on every step and every message: a list that moved would move the start of
    // the prompt, and the provider would read the whole conversation again outside its cache.
    const sentNames = heldBackMcp || heldBackTools ? sentToolNames(tools, [...(heldBackMcp ?? []), ...heldToolsOf(heldBackTools ?? [])]) : undefined
    const sentTools = sentNames ? Object.fromEntries(sentNames.map(name => [name, tools[name]])) : tools
    const toolChars = toolPayloadChars(sentTools)
    const repeatId =
        !continuing && trigger.source === 'chat'
            ? await unansweredRepeatId(agent.id, sessionId, userText, author).catch(err => {
                  logger.warn({ err, agent: agent.id, session: sessionId }, 'reading the unanswered repeat failed')
                  return undefined
              })
            : undefined
    // The request the previous run last sent, as this run sends its own: a summary taken before the turn
    // is asked at the end of it, and the provider reads the conversation back from its cache.
    // The calls of a held tool go out under the name of the tool that runs them: the rebuilt request too.
    const wires = [...(heldBackMcp ? [mcpWire(heldBackMcp)] : []), ...(heldBackTools ? [toolWire(heldBackTools, built.listedOnBridge)] : [])]
    const heldCalls = wires.length > 0 ? heldCallMiddleware(wires) : null
    const cacheKey = stateInSystem ? unattendedCacheKey(agent.id, sentSystem.stable, sentNames ?? Object.keys(tools)) : undefined
    const lastCall = (): LastCall => {
        const caching = (messages: ModelMessage[]) => applyCaching(provider, { system: sentSystem, messages, sessionId, model, ttl: agent.promptCacheTtl, cacheKey, connection: agent.resolved.connection })
        const { system: cachedSystem, providerOptions } = caching([])
        const opened = resolveModel(agent, state.runOverride, tools, undefined, { system: systemText, sessionId, effort })
        return { model: heldCalls ? wrapLanguageModel({ model: opened.model, middleware: heldCalls }) : opened.model, system: cachedSystem, tools, activeTools: sentNames, providerOptions: requestProviderOptions(provider, model, effort, providerOptions, agent.resolved.connection), messagesOf: conversation => caching(repairToolPairs(withToolResultsInToolMessages(conversation))).messages }
    }
    const stored = await prepareRunHistory(ctx, systemPromptText(system), state.runOverride, shared, toolChars, repeatId, continuing, runtime.cli ? undefined : lastCall)
    // The run is over by then: its summary streams to nobody, and its cost is added to the run's. A
    // summary that cannot read the cache costs about what it would save: none is armed.
    const compactWhenIdle = cachedForAnHour
        ? async (): Promise<void> => {
              // A coworker deleted since is left alone: reading its database would bring its folder back.
              if (!existsSync(agentDir(agent.id))) return
              const idle: RunContext = { ...ctx, writer: undefined, abortSignal: undefined, compactionCostMicros: undefined }
              await compactIdleConversation(idle, systemPromptText(system), { override: state.runOverride, signSenders: shared, toolChars, lastCall })
              if (idle.compactionCostMicros) await addRunCost(agent.id, runId, idle.compactionCostMicros)
          }
        : undefined
    const history = repairToolPairs(runtime.cli ? stored : withToolResultsInToolMessages(stored))

    const ready = await readyP
    if ('error' in ready) throw ready.error
    const [memories, mcpServers] = ready.values
    const recall = recallSection(memories, history)

    // Read before the turn is stored: a resumed thread only gets this turn, so the session must
    // hold nothing the thread has not seen.
    const resumeThreadId = runtime.keepsThread ? cliThreadToResume(agent.id, sessionId, connection?.id ?? RERUN_CONNECTION_ID, await lastMessageId(agent.id, sessionId)) : undefined

    return { ctx, effort, system, sentSystem, systemText, stateInSystem, shared, tools, heldBackMcp, heldBackTools, sentNames, sentTools, toolChars, repeatId, history, recall, mcpServers, resumeThreadId, memberInstructionsP, preparedSince, heldCalls, compactWhenIdle, cacheKey }
}
