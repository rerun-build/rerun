import { hubPath, mobileApi, type CallVoice, type SpeakReason } from '@rerun/contracts'
import type { AudioSource } from 'expo-audio'

import { clientHeader, hub, hubHeaders, type Caller } from '@/api/client'
import { environment } from '@/config/environment'

export type StartedCall = { token: string | null; speech: boolean }

export function startCall(caller: Caller, agentId: string, callId: string): Promise<StartedCall> {
    return hub(mobileApi.startCall, { ...caller, body: { agentId, callId } })
}

export async function endCall(caller: Caller, agentId: string, callId: string): Promise<void> {
    await hub(mobileApi.endCall, { ...caller, body: { agentId, callId } })
}

// One sentence read out loud by the hub: signed by the call's token, or by the caller's own headers
// outside a call and on a hub that has nothing to sign with. `reason` counts what the voice costs.
export function speechSource(caller: Caller, started: StartedCall, voice: CallVoice, lang: string, text: string, previous: string | null, reason: SpeakReason): AudioSource {
    const uri = `${environment.apiUrl}${hubPath(mobileApi.speakSentence, {}, { token: started.token ?? undefined, text, voice: voice.id, lang, prev: previous ?? undefined, src: reason })}`
    return started.token ? { uri } : { uri, headers: hubHeaders(clientHeader, caller) }
}
