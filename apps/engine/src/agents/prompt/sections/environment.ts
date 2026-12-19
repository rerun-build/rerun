import { sharedDbPath, sharedDir, workspaceDir } from '../../../config/paths.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const OUTBOUND_NETWORK_NOTE =
    "On a hosted machine, outbound port 25 is closed and 465 may be (mail goes out on 587), and private addresses (10.x, 172.16-31.x, 192.168.x, 169.254.x, 100.64-127.x) are not reachable; on a server its owner runs, the network is the owner's. Before saying a port is blocked, test it with `curl -sv --max-time 5 telnet://portquiz.net:<port>`: if it connects there, the server you tried is the one that dropped you. For FTP or SFTP, connect to the FTP host the hosting panel gives (often ftp.<domain>), never the website's address, which usually answers only on 80 and 443."

const AGENT_DB_SCRIPT_NOTE = ' A script opens your private database through RERUN_AGENT_DB, its absolute path (sqlite3.connect(os.environ["RERUN_AGENT_DB"])), never a .db file of its own.'

function environmentNote(agentId: string, db: boolean, sharedDb: boolean): string {
    const dbSentence = db ? AGENT_DB_SCRIPT_NOTE : ''
    const sharedDbSentence = sharedDb
        ? ` The shared database of this space is at ${sharedDbPath()}, reachable from a script through the RERUN_SHARED_DB environment variable. Such a script runs PRAGMA busy_timeout = 5000 before writing there and keeps its transactions short: other coworkers write to it too.`
        : ''
    return `Your workspace is ${workspaceDir(agentId)}. It is the working directory of shell_exec (its pwd) and its absolute path is in the RERUN_WORKSPACE environment variable. Your fs_ tools are rooted there; your shared_ tools are rooted in the shared space at ${sharedDir()}, which every coworker in this space can read and write.${dbSentence}${sharedDbSentence} This is where your files live and where the user drops files for you. Never treat install or system paths such as /opt/rerun or the engine source tree as your workspace — your files are never there. To find a file, prefer fs_list and fs_search over a raw shell find, and search the shared space with shared_list and shared_search. ${OUTBOUND_NETWORK_NOTE}`
}

// Called by a coworker it holds what a coworker holds: the other coworkers' files are not in reach.
const foremanEnvironmentNote = (foremanId: string, called: boolean, db: boolean) =>
    [
        `You run on the workspace's own server, the one every coworker of this workspace lives on. Your own workspace is ${workspaceDir(foremanId)}: it is the working directory of shell_exec and your fs_ tools are rooted there, so it is where your scratch work and your own deliverables go. Your shared_ tools are rooted in the shared space at ${sharedDir()}, which every coworker reads and writes.${db ? AGENT_DB_SCRIPT_NOTE : ''}`,
        called ? '' : `Each coworker's own files are reached with the agent_files_ tools, passing its handle: agent_files_list and agent_files_search to find a file, agent_files_read before you change anything, agent_files_edit for a surgical change and agent_files_write only for a new file or a full rewrite the user asked for. A coworker may be working in those files while you edit them, so change only what you were asked to. When the work is that coworker's job rather than yours, ask it with send_message instead.`,
        `Never treat /opt/rerun or the engine source tree as anyone's workspace.`,
        OUTBOUND_NETWORK_NOTE,
    ]
        .filter(Boolean)
        .join(' ')

const checkinEnvironmentNote = (foremanId: string) =>
    `You run on the workspace's own server. Your own workspace is ${workspaceDir(foremanId)}, where your fs_ tools are rooted; your shared_ tools are rooted in the shared space at ${sharedDir()}, which every coworker reads and writes; each coworker's own files are read with the agent_files_ tools, passing its handle. In a check-in every one of those only reads.`

export const environmentSection: PromptSection = ({ kind, agent, tools, calledByCoworker }) =>
    section('environment', kind === 'coworker' ? environmentNote(agent.id, tools.db, tools.sharedDb) : kind === 'foreman' ? foremanEnvironmentNote(agent.id, calledByCoworker, tools.db) : checkinEnvironmentNote(agent.id))
