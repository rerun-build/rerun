import { messagesFor, type MessagesRoute } from '@/lib/i18n/route-messages'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages } from 'next-intl/server'

// The messages a segment's pages read, in place of the root's few (see `lib/i18n/route-messages.ts`).
export async function RouteMessages({ route, children }: { route: MessagesRoute; children: React.ReactNode }) {
    return <NextIntlClientProvider messages={messagesFor(await getMessages(), route)}>{children}</NextIntlClientProvider>
}
