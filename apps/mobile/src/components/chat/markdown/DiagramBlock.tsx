import { mobilePages } from '@rerun/contracts'
import { useTranslations } from 'use-intl'

import { HubDrawnBlock, type HubDrawing } from './HubDrawnBlock'

const DIAGRAM: HubDrawing = { page: mobilePages.diagramEmbed, global: 'rerunDiagram', language: 'mermaid', loadingHeight: 160, icon: 'git-fork' }

// A ```mermaid fence, in a Brain page or a chat answer: Mermaid does not run on Hermes, the hub draws it.
export function DiagramBlock({ code }: { code: string }) {
    const t = useTranslations('mobileChat.markdown')
    return <HubDrawnBlock code={code} label={t('diagram')} drawing={DIAGRAM} />
}
