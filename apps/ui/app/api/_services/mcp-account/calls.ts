import { callVoiceFor, callVoicesFor, FOREMAN_AGENT_ID } from '@rerun/contracts'
import { z } from 'zod'

import { speechAvailable } from '@/lib/ai/speak'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { recipientLocale, workspaceLocale } from '@/lib/i18n/recipient-locale'
import { mcpArg, parseArgs } from '@/lib/mcp/args'
import { memberBehindKey } from '@/lib/mcp/member'
import { randomUuid } from '@/lib/random-uuid'
import { API_CALL_TTL_MS, mintApiCallToken } from '@/lib/voice/api-call-token'
import { MAX_LIVE_CALLS_PER_WORKSPACE, openCall } from '@/lib/voice/api-call'
import { webhookOrigin } from '@/lib/webhooks/payload'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { resolveAgentTarget } from '../chat.service'
import type { AccountToolHandler } from './context'

// A BCP 47 tag as the phone sends it: a language, and its region or script when it has one.
const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i

const startCallArgs = z.object({ agentId: mcpArg.required('agentId'), sessionId: mcpArg.string(), language: mcpArg.string(), voice: mcpArg.string() })

export const callTools: Record<string, AccountToolHandler> = {
    start_call: async ({ actor, workspaceId, args, apiKeyId }) => {
        if (!apiKeyId) throw new Error('start_call opens from a workspace API key only.')
        const { agentId, sessionId, language: asked, voice: picked } = parseArgs(startCallArgs, args)
        if (asked && !LANGUAGE_TAG.test(asked)) throw new Error(`"${asked}" is not a language tag: pass one like "de" or "fr-CA".`)

        // Refused now rather than at the first turn: a coworker out of reach, a Chief of Staff with nobody behind the key.
        if (agentId === FOREMAN_AGENT_ID) {
            memberBehindKey(actor)
            if (!(await workspaceHasChiefOfStaff(workspaceId))) throw new Error('This workspace has no Chief of Staff: call one of its coworkers instead.')
        } else await resolveAgentTarget(agentId, 'coworkers.use', actor)

        const userId = actor.kind === 'user' ? actor.userId : null
        const supabase = createServiceRoleClient()
        const language = asked ?? (userId ? await recipientLocale(supabase, userId, workspaceId) : await workspaceLocale(supabase, workspaceId))
        const voices = speechAvailable() ? callVoicesFor(language) : []
        // No voice on this hub, or none for this language: the caller's app reads the sentences itself.
        const voice = voices.length ? (callVoiceFor(language, picked)?.id ?? null) : null
        const speech = voice !== null

        const callId = randomUuid()
        if (!openCall({ callId, workspaceId, sessionId: sessionId ?? null })) throw new Error(`${MAX_LIVE_CALLS_PER_WORKSPACE} calls are already open in this workspace: hang one up with its end URL, or wait until it has been silent for 10 minutes.`)
        const token = mintApiCallToken({ workspaceId, userId, keyId: apiKeyId, agentId, callId, sessionId: sessionId ?? null, language, voice })
        const base = `${await webhookOrigin(workspaceId)}/api/voice/calls/${callId}`
        return {
            callId,
            token,
            expiresAt: new Date(Date.now() + API_CALL_TTL_MS).toISOString(),
            language,
            speech,
            voice,
            voices: voices.map(({ id, name }) => ({ id, name })),
            urls: { turn: `${base}/turn`, interrupt: `${base}/interrupt`, end: `${base}/end` },
        }
    },
}
