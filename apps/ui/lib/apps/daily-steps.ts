import { errorMessage } from '@rerun/contracts'
import { taskLogger as logger } from '@rerun/cloud/tasks'

type Steps = Record<string, () => Promise<unknown>>
type Report<S extends Steps> = { [Name in keyof S]: Awaited<ReturnType<S[Name]>> }

/**
 * The steps of a daily task, one after the other since a step may need what the one before renewed. One
 * that fails stops none of the others: the task fails at the end, with every reason, once the rest is done.
 */
export async function runDailySteps<S extends Steps>(task: string, steps: S): Promise<Report<S>> {
    const report: Record<string, unknown> = {}
    const failures: string[] = []
    for (const [name, step] of Object.entries(steps)) {
        try {
            report[name] = await step()
        } catch (err) {
            failures.push(errorMessage(err))
        }
    }
    logger.log(task, report)
    if (failures.length) throw new Error(failures.join('; '))
    return report as Report<S>
}
