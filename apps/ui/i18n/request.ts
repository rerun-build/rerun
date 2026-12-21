import { appMessages } from '@/lib/i18n/app-messages'
import { requestLocale, requestTimeZone } from '@/lib/i18n/request-locale'
import { getRequestConfig } from 'next-intl/server'

export default getRequestConfig(async () => {
    const locale = await requestLocale()
    const [messages, timeZone] = await Promise.all([appMessages(locale), requestTimeZone()])
    return { locale, messages, timeZone }
})
