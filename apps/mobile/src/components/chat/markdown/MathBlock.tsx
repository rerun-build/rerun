import { mobilePages } from '@rerun/contracts'
import { useTranslations } from 'use-intl'

import { HubDrawnBlock, type HubDrawing } from './HubDrawnBlock'

const FORMULA: HubDrawing = { page: mobilePages.mathEmbed, global: 'rerunMath', language: 'math', loadingHeight: 64, icon: 'eye' }

// A `$$` formula of an answer: KaTeX does not run on Hermes, the hub draws it.
export function MathBlock({ tex }: { tex: string }) {
    const t = useTranslations('mobileChat.markdown')
    return <HubDrawnBlock code={tex} label={t('formula')} drawing={FORMULA} />
}
