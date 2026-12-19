'use client'

import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

// A model its provider published lately: OpenCode's newer than this build's snapshot, or one the
// daily discovery found in the last two weeks.
export function NewModelBadge() {
    const t = useTranslations('connections')
    return (
        <Badge size="xs" tone="brand" className="shrink-0">
            {t('opencode.new')}
        </Badge>
    )
}
