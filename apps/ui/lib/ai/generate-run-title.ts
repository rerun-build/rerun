import type { AiRegion } from '@rerun/contracts'
import { generateObject } from 'ai'
import { z } from 'zod'

import { hasOpenRouterKey, lightModel } from '@/lib/ai/openrouter'

const RUN_TITLE_MAX = 80

// The rules of each field sit in the prompt: several hosts of an open model only hold the answer to the
// schema, and never show the model its descriptions.
const schema = z.object({ title: z.string(), nothingToReport: z.boolean() })

export function runTitlePrompt(routineName: string, report: string, failed: boolean): string {
    const source = failed ? 'error' : 'report'
    return `An automated routine named "${routineName}" just ${failed ? 'failed' : 'finished'}. Title its run in the list of conversations.

Answer in JSON with two fields:
- "title": at most 8 words saying what the run ${failed ? 'stumbled on, in plain words' : 'did or found, with the concrete names and counts'}. Write it in the language the ${source} is written in, whatever the language of the routine's name. No trailing period, never the routine's name nor a generic label such as "weekly report".
- "nothingToReport": true only when the run found nothing new and did nothing.

${failed ? 'Error' : 'Report'}:
${report}`
}

export type RunTitle = { title: string; nothingToReport: boolean }

// `report` is the run's final answer, or the error that ended it. Null when no title could be made:
// the session then keeps its routine's name.
export async function generateRunTitle(routineName: string, report: string, failed: boolean, region: AiRegion = 'global'): Promise<RunTitle | null> {
    if (!hasOpenRouterKey()) return null
    try {
        const { object } = await generateObject({
            model: lightModel(region),
            schema,
            prompt: runTitlePrompt(routineName, report, failed),
            abortSignal: AbortSignal.timeout(15_000),
        })
        const title = object.title.trim().replace(/\.$/, '').slice(0, RUN_TITLE_MAX)
        return title ? { title, nothingToReport: !failed && object.nothingToReport } : null
    } catch (err) {
        console.error('[run-title] generation failed', err)
        return null
    }
}
