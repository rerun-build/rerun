import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { slugify } from '@rerun/contracts'
import { workspaceDir } from '../config/paths.js'

// What was said and written in a call, kept among the coworker's own files: it reads it back after the
// call to write the summary, and a person finds it there too.

const TAIL_LINES = 30

export function transcriptPathOf(title: string, startedAt: string): string {
    return `meetings/${startedAt.slice(0, 10)}-${startedAt.slice(11, 16).replace(':', '')}-${slugify(title, { maxLength: 60 }) || 'call'}.md`
}

const absolute = (agentId: string, path: string) => resolve(workspaceDir(agentId), path)

export async function startTranscript(agentId: string, path: string, header: { title: string; url: string; startedAt: string }): Promise<void> {
    const file = absolute(agentId, path)
    await mkdir(dirname(file), { recursive: true })
    await appendFile(file, `# ${header.title}\n\n${header.url} · ${header.startedAt.slice(0, 16).replace('T', ' ')} UTC\n\n`)
}

export async function appendTranscript(agentId: string, path: string, line: string): Promise<void> {
    const file = absolute(agentId, path)
    await mkdir(dirname(file), { recursive: true })
    await appendFile(file, `${line}\n\n`)
}

export async function transcriptTail(agentId: string, path: string): Promise<string> {
    const text = await readFile(absolute(agentId, path), 'utf8').catch(() => '')
    return text
        .split('\n')
        .filter(line => line.startsWith('**'))
        .slice(-TAIL_LINES)
        .join('\n')
}
