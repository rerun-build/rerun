import { localeDirection, type AppLocale } from '@rerun/i18n'
import { NextIntlClientProvider } from 'next-intl'

import { appMessages } from '@/lib/i18n/app-messages'
import { messagesFor, type MessagesRoute } from '@/lib/i18n/route-messages'

// A page drawn in a language its request does not carry: a card the screenshot service captures for
// someone else, whose browser has no session, cookie nor language of theirs. The `<html>` keeps the
// capture's own language and direction, so the drawing carries its own.
export async function LocaleMessages({ locale, route, children }: { locale: AppLocale; route: MessagesRoute; children: React.ReactNode }) {
    return (
        <NextIntlClientProvider locale={locale} messages={messagesFor(await appMessages(locale), route)}>
            <div lang={locale} dir={localeDirection(locale)} className="contents">
                {children}
            </div>
        </NextIntlClientProvider>
    )
}
