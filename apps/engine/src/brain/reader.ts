import { FOREMAN_AGENT_ID, type BrainPageReader, type BrainReaderPerson } from '@rerun/contracts'
import { agentSpaceId } from './boxes.js'

// Who a run reads the Brain as: its coworker and the person behind it, both. A delegate reads as the
// coworker it works for. The Chief of Staff has no Box and is named on no page: speaking for someone it
// reads what they read, on its own only the pages open to the whole workspace.
export async function runBrainReader(agent: { id: string; hubAgentId?: string; config: { kind?: string } }, person: BrainReaderPerson | undefined): Promise<BrainPageReader> {
    const readsAs = agent.hubAgentId ?? agent.id
    if (agent.config.kind === 'foreman' || readsAs === FOREMAN_AGENT_ID) return person ? { person } : { coworker: { id: FOREMAN_AGENT_ID, spaceId: null } }
    return { coworker: { id: readsAs, spaceId: await agentSpaceId(readsAs) }, ...(person ? { person } : {}) }
}
