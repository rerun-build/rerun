import { pageStepDetail, pageStepStatus, pageStepSymbolOf, type PageStepCopy, type PageStepLine } from '@rerun/contracts'

import type { StepGroupItem } from '@/components/chat/StepGroup'
import { StepRow } from '@/components/chat/StepRow'
import { iconOfSymbol } from '@/lib/tool-meta'

// A call that fills in a page reads as what it did there, one line per field, not as one tool step.
export function pageStepItems(lines: PageStepLine[], { key, t, ...shared }: { key: string; t: PageStepCopy } & Pick<StepGroupItem, 'runningLabel' | 'act'>): StepGroupItem[] {
    return lines.map((line, index) => {
        const iconProps = { icon: iconOfSymbol(pageStepSymbolOf(line)) }
        const status = pageStepStatus(line)
        return { ...shared, key: `${key}-${index}`, iconProps, status, node: <StepRow iconProps={iconProps} label={line.target} detail={pageStepDetail(line, t)} status={status} /> }
    })
}
