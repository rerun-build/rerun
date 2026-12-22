import { reportBestEffortFailure } from '@rerun/contracts'

import { cancelRun } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'

// Every run is tried, whatever happens to the others. Answers those the engine did not confirm
// stopped, each reported: they may still be running and spending.
export async function cancelRuns(conn: EngineConnection, agentId: string, runIds: string[]): Promise<string[]> {
    const outcomes = await Promise.all(
        runIds.map(runId =>
            cancelRun(conn, agentId, runId).then(
                () => null,
                err => {
                    reportBestEffortFailure(err, 'run not cancelled', { run: runId })
                    return runId
                }
            )
        )
    )
    return outcomes.filter(runId => runId !== null)
}
