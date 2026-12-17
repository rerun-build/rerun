import { MAX_TEXT_WRITE_CHARS } from '@rerun/contracts'
import { z } from 'zod'

import { agentFilesBase, uploadFile as engineUploadFile, writeFileText as engineWriteFileText } from '@/lib/engine/client'
import { MAX_UPLOAD_MB } from '@/lib/mcp/agent-tools'
import { mcpArg, parseArgs } from '@/lib/mcp/args'

import { resolveAgentTarget } from '../chat.service'
import type { AccountToolHandler } from './context'

const uploadArgs = z.object({
    agentId: mcpArg.required('agentId'),
    path: mcpArg.required('path'),
    content: mcpArg.read(v => (typeof v === 'string' ? v : '')),
    encoding: mcpArg.string(),
})

export const fileTools: Record<string, AccountToolHandler> = {
    upload_workspace_file: async ({ actor, args }) => {
        const { agentId, path: rawPath, content, encoding } = parseArgs(uploadArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        const path = rawPath.replace(/^\/+/, '')
        const base = agentFilesBase(engineAgentId)
        const isBase64 = encoding === 'base64'
        const bytes = Buffer.from(content, isBase64 ? 'base64' : 'utf8')
        if (bytes.byteLength > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(`The file is over ${MAX_UPLOAD_MB} MB${isBase64 ? ' once decoded' : ''}.`)
        const slash = path.lastIndexOf('/')
        const name = path.slice(slash + 1)
        if (!name) throw new Error('path must name a file, e.g. "assets/logo.png".')
        // The JSON write caps its content at MAX_TEXT_WRITE_CHARS on the engine; a longer text
        // travels as bytes through the raw upload, the same door as a binary.
        if (!isBase64 && content.length <= MAX_TEXT_WRITE_CHARS) {
            await engineWriteFileText(conn, base, path, content)
        } else {
            await engineUploadFile(conn, base, new File([bytes], name), slash > 0 ? path.slice(0, slash) : '')
        }
        return { path, bytes: bytes.byteLength }
    },
}
