import { CHAT_ATTACHMENTS_DIR, hubPath, mobileApi, uniqueAttachmentName, type HubPathParams, type HubQueryValues, type HubResponse } from '@rerun/contracts'
import { File } from 'expo-file-system'

import { apiErrorOf, clientHeader, hubHeaders, readUploadAnswer, type Caller } from '@/api/client'
import type { FileOwner } from '@/api/files'
import { environment } from '@/config/environment'
import { translatorFor } from '@/i18n/translator'

const randomToken = () => Math.random().toString(36).slice(2, 8)

async function bytesOf(uri: string): Promise<Blob> {
    return (await fetch(uri)).blob()
}

type UploadEndpoint = typeof mobileApi.uploadAgentFile | typeof mobileApi.uploadForemanFile | typeof mobileApi.transcribeVoice

const uploadUrl = <E extends UploadEndpoint>(endpoint: E, query: HubQueryValues) => `${environment.apiUrl}${hubPath(endpoint, {} as HubPathParams<E>, query)}`
const uploadHeaders = (caller: Caller) => ({ ...hubHeaders(clientHeader, caller), 'Content-Type': 'application/octet-stream' })

function uploadAnswer<E extends UploadEndpoint>(endpoint: E, status: number, payload: unknown): HubResponse<E> {
    if (status < 200 || status >= 300) throw apiErrorOf(status, payload, translatorFor('mobileCommon')('errors.uploadFailed', { status }))
    return readUploadAnswer(endpoint, payload)
}

async function postBytes<E extends UploadEndpoint>(caller: Caller, endpoint: E, query: HubQueryValues, body: Blob, signal?: AbortSignal): Promise<HubResponse<E>> {
    const response = await fetch(uploadUrl(endpoint, query), { method: 'POST', headers: uploadHeaders(caller), body, signal })
    return uploadAnswer(endpoint, response.status, await response.json().catch(() => null))
}

const jsonOf = (body: string): unknown => {
    try {
        return JSON.parse(body)
    } catch {
        return null
    }
}

// Streamed from the disk by the native side: an attachment weighs up to 100 MB, too much to hold in memory.
async function postFile<E extends UploadEndpoint>(caller: Caller, endpoint: E, query: HubQueryValues, file: File, signal?: AbortSignal): Promise<HubResponse<E>> {
    const { status, body } = await file.upload(uploadUrl(endpoint, query), { headers: uploadHeaders(caller), sessionType: 'foreground', signal })
    return uploadAnswer(endpoint, status, jsonOf(body))
}

// A photo, a video or a file goes to the coworker's own folder on its machine, under chat-uploads like
// the web's, and the message names its path.
export async function uploadChatFile(caller: Caller, agentId: string, uri: string, fileName: string, signal?: AbortSignal): Promise<string> {
    const file = new File(uri)
    const name = uniqueAttachmentName(fileName, randomToken())
    const { path } = await postFile(caller, mobileApi.uploadAgentFile, { agentId, name, size: String(file.size), dir: CHAT_ATTACHMENTS_DIR }, file, signal)
    return path
}

// A file imported into the Brain lands in the workspace's shared folder, in the folder it was added from.
export async function uploadSharedFile(caller: Caller, uri: string, fileName: string, dir: string): Promise<string> {
    const file = new File(uri)
    const { path } = await postFile(caller, mobileApi.uploadAgentFile, { scope: 'shared', name: fileName, size: String(file.size), ...(dir ? { dir } : {}) }, file)
    return path
}

// A voice message's audio lands next to the conversation's other uploads, where the bubble plays it
// back from, on the phone as on the web.
export async function uploadVoiceRecording(caller: Caller, owner: FileOwner, uri: string, signal?: AbortSignal): Promise<string> {
    const blob = await bytesOf(uri)
    const name = `${Date.now().toString(36)}-${randomToken()}-voice.m4a`
    const common = { name, size: String(blob.size), dir: CHAT_ATTACHMENTS_DIR }
    const uploaded = owner.kind === 'agent' ? postBytes(caller, mobileApi.uploadAgentFile, { agentId: owner.agentId, ...common }, blob, signal) : postBytes(caller, mobileApi.uploadForemanFile, { sessionId: owner.sessionId, ...common }, blob, signal)
    const { path } = await uploaded
    return path
}

// The hub's transcription, the one the web's voice messages use. iOS records AAC in an m4a file.
export async function transcribeRecording(caller: Caller, uri: string, signal?: AbortSignal): Promise<string> {
    const { text } = await postBytes(caller, mobileApi.transcribeVoice, { format: 'm4a' }, await bytesOf(uri), signal)
    return text
}
