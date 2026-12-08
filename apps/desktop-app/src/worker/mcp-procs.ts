import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import { REMOTE_MAX_MCP_SERVERS, REMOTE_MCP_OUTPUT_CHUNK_CHARS, type RemoteEventFrame } from '@rerun/contracts'
import { RemoteFailure } from './failure'
import { killTree } from './process-tree'

const STDERR_KEPT_CHARS = 4000

type McpProc = { computerId: string; child: ChildProcessWithoutNullStreams; seq: number; stderr: string; stopping: boolean }

export type McpStart = { procId: string; command: string; args: string[]; env: Record<string, string>; cwd: string }

export type McpProcsDeps = {
    env: () => Promise<NodeJS.ProcessEnv>
    // What the server prints and that it ended, for the engine of the link that started it.
    tell: (computerId: string, frame: RemoteEventFrame) => void
    platform: NodeJS.Platform
}

// cmd.exe reads one command line: an argument with a space or a quote is wrapped and its quotes doubled.
function windowsArg(arg: string): string {
    return arg === '' || /[\s"&|<>^()%!]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg
}

// The MCP servers this computer runs for its engines, stdin and stdout open for as long as the
// engine keeps them. Unlike a job, nothing is written to disk: a server outlives neither its link
// nor the worker.
export class McpProcs {
    private readonly procs = new Map<string, McpProc>()

    constructor(private readonly deps: McpProcsDeps) {}

    count(): number {
        return this.procs.size
    }

    async start(computerId: string, request: McpStart): Promise<{ pid: number }> {
        if (this.procs.has(request.procId)) throw new RemoteFailure('invalid', `An MCP server ${request.procId} already runs on this computer.`)
        if (this.procs.size >= REMOTE_MAX_MCP_SERVERS) throw new RemoteFailure('busy', `This computer already runs ${REMOTE_MAX_MCP_SERVERS} MCP servers.`)
        const env = { ...(await this.deps.env()), ...request.env }
        const windows = this.deps.platform === 'win32'
        // On Windows `npx` and `uvx` are .cmd files, which only cmd.exe starts.
        const child = windows
            ? spawn([request.command, ...request.args].map(windowsArg).join(' '), [], { cwd: request.cwd, env, shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
            : spawn(request.command, request.args, { cwd: request.cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
        const pid = await new Promise<number>((resolve, reject) => {
            child.once('spawn', () => resolve(child.pid ?? 0))
            child.once('error', err => reject(new RemoteFailure('not_found', `${request.command} could not start on this computer: ${err.message}`)))
        })
        const proc: McpProc = { computerId, child, seq: 0, stderr: '', stopping: false }
        this.procs.set(request.procId, proc)
        const decoder = new StringDecoder('utf8')
        child.stdout.on('data', (chunk: Buffer) => this.output(request.procId, proc, decoder.write(chunk)))
        child.stderr.setEncoding('utf8')
        child.stderr.on('data', (text: string) => {
            proc.stderr = (proc.stderr + text).slice(-STDERR_KEPT_CHARS)
        })
        // A write to a server that just exited fails with EPIPE: its end comes as `mcp.exited`.
        child.stdin.on('error', () => {})
        // `close`, not `exit`: the end is told once stdout and stderr were read to their last byte.
        child.once('close', (code, signal) => {
            this.output(request.procId, proc, decoder.end())
            if (this.procs.get(request.procId) === proc) this.procs.delete(request.procId)
            this.deps.tell(computerId, { type: 'event', event: 'mcp.exited', procId: request.procId, code, signal, stderr: proc.stderr })
        })
        return { pid }
    }

    // Written before the next request of the socket is read: the lines reach the server in the order
    // the engine sent them.
    send(computerId: string, procId: string, data: string): { written: boolean } {
        const proc = this.procs.get(procId)
        if (!proc || proc.computerId !== computerId || proc.stopping || !proc.child.stdin.writable) throw new RemoteFailure('not_found', 'This MCP server is no longer running on this computer.')
        proc.child.stdin.write(data)
        return { written: true }
    }

    stop(computerId: string, procId: string): { stopped: boolean } {
        const proc = this.procs.get(procId)
        if (!proc || proc.computerId !== computerId) return { stopped: false }
        this.end(proc)
        return { stopped: true }
    }

    // The link dropped or was removed: what it started stops with it.
    stopLink(computerId: string): void {
        for (const proc of this.procs.values()) if (proc.computerId === computerId) this.end(proc)
    }

    stopAll(): void {
        for (const proc of this.procs.values()) this.end(proc)
    }

    private end(proc: McpProc): void {
        if (proc.stopping) return
        proc.stopping = true
        proc.child.stdin.end()
        killTree(proc.child, this.deps.platform)
    }

    private output(procId: string, proc: McpProc, text: string): void {
        for (let at = 0; at < text.length; at += REMOTE_MCP_OUTPUT_CHUNK_CHARS) {
            this.deps.tell(proc.computerId, { type: 'event', event: 'mcp.output', procId, seq: proc.seq++, data: text.slice(at, at + REMOTE_MCP_OUTPUT_CHUNK_CHARS) })
        }
    }
}
