import { brainDiagramEmbedMessageSchema, hubPath, mobilePages } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import Animated from 'react-native-reanimated'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useTranslations } from 'use-intl'

import { Icon } from '@/components/ui/Icon'
import { environment } from '@/config/environment'
import { layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { CodeBlock, Frame } from './CodeBlock'

const LOADING_HEIGHT = 160

// A hub that never answers (an older one, a dead connection) leaves the code rather than an empty frame.
const DRAW_TIMEOUT_MS = 15_000

const diagramEmbedUrl = () => `${environment.apiUrl}${hubPath(mobilePages.diagramEmbed, {})}`

function readMessage(data: string) {
    try {
        const parsed = brainDiagramEmbedMessageSchema.safeParse(JSON.parse(data))
        return parsed.success ? parsed.data : null
    } catch {
        return null
    }
}

function ModeButton({ showing, onPress }: { showing: 'diagram' | 'source'; onPress: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.markdown')
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={showing === 'diagram' ? t('source') : t('diagram')}
            hitSlop={8}
            style={({ pressed }) => ({ height: 28, paddingHorizontal: spacing.sm, justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}
        >
            <Icon name={showing === 'diagram' ? 'code' : 'git-fork'} size={13} color={theme.mutedForeground} />
        </Pressable>
    )
}

/**
 * A ```mermaid fence, in a Brain page or a chat answer. Mermaid does not run on Hermes, so the hub
 * draws it in a web view; when it cannot (offline, a syntax error, an older hub), the block stays the
 * code it was.
 */
export function DiagramBlock({ code }: { code: string }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.markdown')
    const [showing, setShowing] = useState<'diagram' | 'source'>('diagram')
    const [height, setHeight] = useState<number | null>(null)
    const [failed, setFailed] = useState(false)
    const source = code.replace(/\n+$/, '')
    const toggle = () => setShowing(current => (current === 'diagram' ? 'source' : 'diagram'))

    useEffect(() => {
        if (height !== null || failed || showing !== 'diagram') return
        const timer = setTimeout(() => setFailed(true), DRAW_TIMEOUT_MS)
        return () => clearTimeout(timer)
    }, [height, failed, showing])

    if (failed) return <CodeBlock code={source} language="mermaid" />
    if (showing === 'source') return <CodeBlock code={source} language="mermaid" label={t('diagram')} actions={<ModeButton showing="source" onPress={toggle} />} />

    const onMessage = (event: WebViewMessageEvent) => {
        const message = readMessage(event.nativeEvent.data)
        if (message?.kind === 'drawn') setHeight(message.height)
        else if (message?.kind === 'failed') setFailed(true)
    }
    const embedded = JSON.stringify({ source, theme: theme.scheme === 'dark' ? 'dark' : 'light' })

    return (
        <Frame label={t('diagram')} copyText={source} actions={<ModeButton showing="diagram" onPress={toggle} />}>
            <Animated.View layout={layoutTransition} style={{ height: height ?? LOADING_HEIGHT }}>
                <WebView
                    key={theme.scheme}
                    source={{ uri: diagramEmbedUrl() }}
                    injectedJavaScriptBeforeContentLoaded={`window.rerunDiagram = ${embedded}; true;`}
                    onMessage={onMessage}
                    onError={() => setFailed(true)}
                    onHttpError={() => setFailed(true)}
                    onShouldStartLoadWithRequest={request => request.url.startsWith(diagramEmbedUrl())}
                    originWhitelist={[environment.apiUrl]}
                    scrollEnabled={false}
                    bounces={false}
                    style={{ flex: 1, backgroundColor: 'transparent' }}
                />
            </Animated.View>
        </Frame>
    )
}
