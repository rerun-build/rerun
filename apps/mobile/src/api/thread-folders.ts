import { mobileApi, type ThreadFolder, type ThreadFolders } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchThreadFolders(caller: Caller, agentId: string): Promise<ThreadFolders> {
    return hub(mobileApi.listThreadFolders, { ...caller, params: { id: agentId } })
}

export async function createThreadFolder(caller: Caller, agentId: string, name: string, parentId: string | null): Promise<ThreadFolder> {
    return hub(mobileApi.createThreadFolder, { ...caller, params: { id: agentId }, body: { name, parentId } })
}

export async function renameThreadFolder(caller: Caller, agentId: string, folderId: string, name: string): Promise<void> {
    await hub(mobileApi.renameThreadFolder, { ...caller, params: { id: agentId, folderId }, body: { name } })
}

// Its sub-folders go with it; their conversations go back to their places.
export async function deleteThreadFolder(caller: Caller, agentId: string, folderId: string): Promise<void> {
    await hub(mobileApi.deleteThreadFolder, { ...caller, params: { id: agentId, folderId } })
}

// `folderId` null takes the conversation out of its folder.
export async function fileConversation(caller: Caller, agentId: string, conversationId: string, folderId: string | null): Promise<void> {
    await hub(mobileApi.fileConversation, { ...caller, params: { id: agentId, conversationId }, body: { folderId } })
}
