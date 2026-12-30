'use client'

import { bestEffort, isRecord, isToolPart, stripBridgePrefix, toolNameOf } from '@rerun/contracts'
import { useCallback, useSyncExternalStore } from 'react'
import type { AgentContext, ModelSelectorContext } from '@/app/api/_actions/agent.actions'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { dropModelPick, readAgentModel } from '@/hooks/useAgentModel'

// The model picker and the setup gate both read the agent from its Box, and both mount with every
// conversation tab, every composer swap and every panel. One store per agent keeps that to a
// single read until something changes the agent. A read that failed is not kept: the next mount
// asks again, the way every mount used to.

export type AgentContextState = { context: AgentContext | null; loaded: boolean }

const EMPTY: AgentContextState = { context: null, loaded: false }

const snapshots = new Map<string, AgentContextState>()
const listeners = new Map<string, Set<() => void>>()
const inflight = new Map<string, Promise<void>>()

function emit(agentId: string) {
    for (const listener of listeners.get(agentId) ?? []) listener()
}

// A failed read is asked again while a picker still shows the agent, so it does not wait on a spinner
// for the next mount.
const FAILED_READ_RETRY_MS = 3_000
const FAILED_READ_RETRIES = 3

// The read already under way is the one a caller waits on.
function load(agentId: string, attempt = 0): Promise<void> {
    const running = inflight.get(agentId)
    if (running) return running
    const read = readAgent(agentId, attempt)
    inflight.set(agentId, read)
    return read
}

async function readAgent(agentId: string, attempt: number) {
    let context: AgentContext
    try {
        context = await readBootPartFor('agentContext', agentId)
        snapshots.set(agentId, { context, loaded: true })
    } catch (error) {
        askAgain(agentId, attempt)
        throw error
    } finally {
        inflight.delete(agentId)
    }
    emit(agentId)
    if (!context.model.loaded) askAgain(agentId, attempt)
}

function read(agentId: string, attempt = 0) {
    bestEffort(load(agentId, attempt), 'agent context not read')
}

function askAgain(agentId: string, attempt: number) {
    if (attempt >= FAILED_READ_RETRIES) return
    setTimeout(() => {
        if (listeners.get(agentId)?.size && !snapshots.get(agentId)?.context?.model.loaded) read(agentId, attempt + 1)
    }, FAILED_READ_RETRY_MS)
}

function subscribe(agentId: string, listener: () => void) {
    let set = listeners.get(agentId)
    if (!set) {
        set = new Set()
        listeners.set(agentId, set)
    }
    set.add(listener)
    const current = snapshots.get(agentId)
    if (!current || !current.context?.model.loaded) read(agentId)
    return () => {
        set.delete(listener)
    }
}

// Re-reads the agent while what is known keeps showing.
export function invalidateAgentContext(agentId: string) {
    read(agentId)
}

// Every agent read so far resolves its model against the box's connections: plugging one in, pulling
// one out or moving the box default changes what each of them runs, pin or not.
export function invalidateLoadedAgentContexts() {
    for (const agentId of snapshots.keys()) read(agentId)
}

// The machine came back: every picker still showing an agent whose model it could not read asks again,
// instead of waiting on its spinner for the next mount.
export function reloadUnreadAgentContexts() {
    for (const [agentId, set] of listeners) if (set.size && !snapshots.get(agentId)?.context?.model.loaded) read(agentId)
}

function isOwnModelSwitch(part: { input?: unknown; output?: unknown }, tool: string): boolean {
    const called = tool === 'tool_call' && isRecord(part.input) && typeof part.input.tool === 'string' ? stripBridgePrefix(part.input.tool.trim()) : tool
    return called === 'set_own_model' && !(isRecord(part.output) && 'error' in part.output)
}

// The agent of the chat switched its own model: once it is read again, the conversation's pick, which
// would outweigh it on the next message, gives way. Read in that order, or the picker would find the
// former pin still there and write the same pick back.
function followOwnSwitch({ agentId, conversationId }: OwnAgent) {
    const carried = readAgentModel(agentId, conversationId)
    load(agentId).then(
        () => dropModelPick(agentId, conversationId, carried),
        () => {}
    )
}

// The agent of the chat, and the conversation whose pick it sends: none for the Chief of Staff.
export type OwnAgent = { agentId: string; conversationId?: string }

// A turn that changed what an agent runs on: the Chief of Staff setting a coworker, or the agent of the
// chat switching its own model (`own`). Every picker showing it reads it again, or the app keeps the
// model it loaded with until a reload (RER-284). A switch refused by the hub answers an `error`; held
// back in a run, set_own_model is run through tool_call, under the bridge's prefix on a CLI.
export function reReadAgentsChangedBy(parts: readonly { type: string }[], own?: OwnAgent) {
    for (const part of parts) {
        if (!isToolPart(part) || part.state !== 'output-available') continue
        const tool = toolNameOf(part)
        if (isOwnModelSwitch(part, tool)) {
            if (own) followOwnSwitch(own)
        } else if (tool === 'set_default_model' || tool === 'set_model_routes' || tool === 'enable_smart_routing_for_all') invalidateLoadedAgentContexts()
        else if (tool === 'update_agent' && isRecord(part.input) && typeof part.input.agentId === 'string' && snapshots.has(part.input.agentId)) invalidateAgentContext(part.input.agentId)
    }
}

// The pick the user just made, shown everywhere the agent is open before the engine confirms it.
export function patchAgentModel(agentId: string, model: Partial<ModelSelectorContext>) {
    const current = snapshots.get(agentId)?.context
    if (!current) return
    snapshots.set(agentId, { context: { ...current, model: { ...current.model, ...model } }, loaded: true })
    emit(agentId)
}

export function useAgentContext(agentId: string): AgentContextState {
    const subscribeToAgent = useCallback((listener: () => void) => subscribe(agentId, listener), [agentId])
    return useSyncExternalStore(
        subscribeToAgent,
        () => snapshots.get(agentId) ?? EMPTY,
        () => EMPTY,
    )
}
