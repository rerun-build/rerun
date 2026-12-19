import { hubPath, mobileApi, type CoworkerShareCardId, type CoworkerShareFormat, type CoworkerShareView } from '@rerun/contracts'
import { Directory, File, Paths } from 'expo-file-system'

import { hub, type Caller } from '@/api/client'
import { fileHeaders } from '@/api/files'
import { environment } from '@/config/environment'

export async function fetchCoworkerShare(caller: Caller, agentId: string): Promise<CoworkerShareView> {
    return hub(mobileApi.getCoworkerShare, { ...caller, params: { id: agentId } })
}

export async function shareCoworker(caller: Caller, agentId: string): Promise<string> {
    return (await hub(mobileApi.shareCoworker, { ...caller, params: { id: agentId } })).link
}

export async function unshareCoworker(caller: Caller, agentId: string): Promise<void> {
    await hub(mobileApi.unshareCoworker, { ...caller, params: { id: agentId } })
}

export const coworkerCardUrl = (agentId: string, card: CoworkerShareCardId, format: CoworkerShareFormat) => `${environment.apiUrl}${hubPath(mobileApi.getCoworkerShareCard, { id: agentId }, { card, format })}`

// A card as a picture in the cache, ready for the share sheet or the photos.
export async function downloadCoworkerCard(caller: Caller, agentId: string, card: CoworkerShareCardId, format: CoworkerShareFormat): Promise<string> {
    const folder = new Directory(Paths.cache, 'coworker-share', String(Date.now()))
    folder.create({ intermediates: true })
    const file = await File.downloadFileAsync(coworkerCardUrl(agentId, card, format), new File(folder, `${card}-${format}.png`), { headers: fileHeaders(caller), idempotent: true })
    return file.uri
}
