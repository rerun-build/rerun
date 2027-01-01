import { useTranslations } from 'next-intl'
import { GateScreen, type GateBrand } from '@/components/published/GateScreen'
import type { Unserved } from '@/lib/published/source'

// The gate's screen for a link whose bytes are out of reach: its machine is on its way back, or there is
// nothing left to wait for. The page that shows it asks again on its own.
export function UnservedScreen({ state, brand }: { state: Unserved; brand: GateBrand }) {
    const t = useTranslations('publicPages')
    return <GateScreen brand={brand} lock={null} title={t(`${state}.title`)} subtitle={t(`${state}.subtitle`)} />
}
