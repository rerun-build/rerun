import { hubPath, mobilePages, terminalEmbedMessageSchema, terminalKind, type TerminalEmbed } from '@rerun/contracts'
import { Redirect, router } from 'expo-router'
import { useRef, useState } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useTranslations } from 'use-intl'

import { terminalAnswer } from '@/api/terminal'
import { useCaller } from '@/auth/useCaller'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { environment } from '@/config/environment'
import { useKeyboardHeight } from '@/lib/keyboard-height'
import { takePendingTerminalOpen, type TerminalOpen } from '@/terminal/open-terminal'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

function askedId(data: string): number | null {
    try {
        return terminalEmbedMessageSchema.safeParse(JSON.parse(data)).data?.id ?? null
    } catch {
        return null
    }
}

// A terminal on a linked computer or on the workspace's machine: a shell, or the output of a job.
export default function TerminalRoute() {
    const [open] = useState(takePendingTerminalOpen)
    if (!open) return <Redirect href="/" />
    return <TerminalPage {...open} />
}

// Drawn by the web's own terminal, in a page of the hub that has no session: each socket is asked from here.
export function TerminalPage({ target, title }: TerminalOpen) {
    const t = useTranslations('mobileChat.terminal')
    const tc = useTranslations('mobileCommon.actions')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    const caller = useCaller()
    const web = useRef<WebView<object>>(null)
    const [failed, setFailed] = useState(false)
    const [embedded] = useState(() => JSON.stringify({ kind: terminalKind(target), title } satisfies TerminalEmbed))
    // The theme it opened with: loading the page again would end the shell.
    const [url] = useState(() => `${environment.apiUrl}${hubPath(mobilePages.terminalViewer, {}, { theme: theme.scheme === 'dark' ? 'dark' : 'light' })}`)

    const onMessage = async (event: WebViewMessageEvent) => {
        const id = askedId(event.nativeEvent.data)
        if (id === null || !caller) return
        const answer = await terminalAnswer(caller, target, id)
        web.current?.injectJavaScript(`window.rerunTerminalAnswer && window.rerunTerminalAnswer(${JSON.stringify(answer)}); true;`)
    }

    const keyboard = useKeyboardHeight()
    const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(keyboard.height.value, insets.bottom) }))

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: insets.top + spacing.sm, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: theme.border }}>
                <Icon name="terminal" size={16} color={theme.mutedForeground} />
                <AppText variant="headline" numberOfLines={1} style={{ flex: 1 }}>
                    {title}
                </AppText>
                <Button size="sm" variant="outline" label={tc('close')} onPress={() => router.back()} />
            </View>
            <Animated.View style={[{ flex: 1, paddingLeft: pane.left, paddingRight: pane.right }, lift]}>
                {failed ? (
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl }}>
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {t('failed')}
                        </AppText>
                        <Button size="sm" variant="outline" label={t('retry')} onPress={() => setFailed(false)} />
                    </View>
                ) : (
                    caller && (
                        <WebView
                            ref={web}
                            testID="terminal-page"
                            source={{ uri: url }}
                            injectedJavaScriptBeforeContentLoaded={`window.rerunTerminal = ${embedded}; true;`}
                            onMessage={event => void onMessage(event)}
                            onError={() => setFailed(true)}
                            onHttpError={() => setFailed(true)}
                            onContentProcessDidTerminate={() => web.current?.reload()}
                            onShouldStartLoadWithRequest={request => request.url.startsWith(url)}
                            originWhitelist={[environment.apiUrl]}
                            keyboardDisplayRequiresUserAction={false}
                            hideKeyboardAccessoryView
                            bounces={false}
                            scrollEnabled={false}
                            style={{ flex: 1, backgroundColor: theme.background }}
                        />
                    )
                )}
            </Animated.View>
        </View>
    )
}
