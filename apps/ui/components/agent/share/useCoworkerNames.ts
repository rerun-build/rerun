import { formatList } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'

const NAMED = 3

// « Scout, Penny and Atlas », and past three « Scout, Penny and 4 others ».
export function useCoworkerNames(): (names: string[]) => string {
    const t = useTranslations('agent.sharedTeam')
    const locale = useLocale()
    return names => (names.length > NAMED ? t('names', { names: names.slice(0, NAMED - 1).join(', '), count: names.length - NAMED + 1 }) : formatList(names, locale))
}
