import { hubEmbedMessageSchema, hubPath, mobilePages } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import Animated from 'react-native-reanimated'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { useTranslations } from 'use-intl'

import { Icon, type IconName } from '@/components/ui/Icon'
import { environment } from '@/config/environment'
import { layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { CodeBlock, Frame } from './CodeBlock'

// A hub that never answers (an older one, a dead connection) leaves the code rather than an empty frame.
const DRAW_TIMEOUT_MS = 15_000

export type HubDrawing = {
    page: typeof mobilePages.diagramEmbed | typeof mobilePages.mathEmbed
    // Where the page reads the source and the theme: `window.<global>`.
    global: 'rerunDiagram' | 'rerunMath'
    language: string
    loadingHeight: number
    // The button that brings the drawing back from the source.
    icon: IconName
}

function readMessage(data: string) {
    try {
        const parsed = hubEmbedMessageSchema.safeParse(JSON.parse(data))
        return parsed.success ? parsed.data : null
    } catch {
        return null
    }
}

function ModeButton({ showing, label, icon, onPress }: { showing: 'drawing' | 'source'; label: string; icon: IconName; onPress: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.markdown')
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={showing === 'drawing' ? t('source') : label}
            hitSlop={8}
            style={({ pressed }) => ({ height: 28, paddingHorizontal: spacing.sm, justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}
        >
            <Icon name={showing === 'drawing' ? 'code' : icon} size={13} color={theme.mutedForeground} />
        </Pressable>
    )
}

/**
 * A block Hermes cannot draw (Mermaid, KaTeX), drawn by a page of the hub in a web view; when it
 * cannot (offline, a syntax error, an older hub), the block stays the code it was.
 */
export function HubDrawnBlock({ code, label, drawing }: { code: string; label: string; drawing: HubDrawing }) {
    const theme = useTheme()
    const [showing, setShowing] = useState<'drawing' | 'source'>('drawing')
    const [height, setHeight] = useState<number | null>(null)
    const [failed, setFailed] = useState(false)
    const source = code.replace(/\n+$/, '')
    const toggle = () => setShowing(current => (current === 'drawing' ? 'source' : 'drawing'))
    const url = `${environment.apiUrl}${hubPath(drawing.page, {})}`

    useEffect(() => {
        if (height !== null || failed || showing !== 'drawing') return
        const timer = setTimeout(() => setFailed(true), DRAW_TIMEOUT_MS)
        return () => clearTimeout(timer)
    }, [height, failed, showing])

    if (failed) return <CodeBlock code={source} language={drawing.language} />
    if (showing === 'source') return <CodeBlock code={source} language={drawing.language} label={label} actions={<ModeButton showing="source" label={label} icon={drawing.icon} onPress={toggle} />} />

    const onMessage = (event: WebViewMessageEvent) => {
        const message = readMessage(event.nativeEvent.data)
        if (message?.kind === 'drawn') setHeight(message.height)
        else if (message?.kind === 'failed') setFailed(true)
    }
    const embedded = JSON.stringify({ source, theme: theme.scheme === 'dark' ? 'dark' : 'light' })

    return (
        <Frame label={label} copyText={source} actions={<ModeButton showing="drawing" label={label} icon={drawing.icon} onPress={toggle} />}>
            <Animated.View layout={layoutTransition} style={{ height: height ?? drawing.loadingHeight }}>
                <WebView
                    key={theme.scheme}
                    source={{ uri: url }}
                    injectedJavaScriptBeforeContentLoaded={`window.${drawing.global} = ${embedded}; true;`}
                    onMessage={onMessage}
                    onError={() => setFailed(true)}
                    onHttpError={() => setFailed(true)}
                    onShouldStartLoadWithRequest={request => request.url.startsWith(url)}
                    originWhitelist={[environment.apiUrl]}
                    scrollEnabled={false}
                    bounces={false}
                    style={{ flex: 1, backgroundColor: 'transparent' }}
                />
            </Animated.View>
        </Frame>
    )
}
