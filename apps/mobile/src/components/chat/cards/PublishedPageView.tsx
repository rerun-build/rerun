import { publishedHostOf, type PublishedAccessMode } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { useTranslations } from 'use-intl'

import { openPublishedPage } from '@/api/published'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { openExternalUrl } from '@/lib/url'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

export const ACCESS_SYMBOLS: Record<PublishedAccessMode, IconName> = { public: 'globe', workspace: 'users', password: 'lock', invited: 'mail' }

const MAX_PAGE_HEIGHT = 480
const PAGE_SHARE_OF_SCREEN = 0.62

type Props = { slug: string; url: string; access: PublishedAccessMode; workspaceName: string; onUnavailable: () => void }

type Frame = { source: string | null; key: number }

// A page a coworker shows in the thread, live and usable in a small browser window, as the web's chat
// draws it. The page's host gets a ticket of the person on every load, so a page kept for the
// workspace opens signed in, and a button of the page (Mark done) writes without leaving the thread.
// No address (no host of its own, the link out of reach, a failure): the thread shows its card instead.
export function PublishedPageView({ slug, url, access, workspaceName, onUnavailable }: Props) {
    const theme = useTheme()
    const t = useTranslations('mobileCards.published')
    const caller = useCaller()
    const { height: screenHeight } = useWindowDimensions()
    const [frame, setFrame] = useState<Frame>({ source: null, key: 0 })
    const [loadedKey, setLoadedKey] = useState<number | null>(null)
    // Read when a load starts: a renewed session token must not load every page of the thread again.
    const callerRef = useRef(caller)
    const onUnavailableRef = useRef(onUnavailable)
    useEffect(() => {
        callerRef.current = caller
        onUnavailableRef.current = onUnavailable
    }, [caller, onUnavailable])
    const ready = caller !== null

    const freshAddress = useCallback(async () => {
        const current = callerRef.current
        return current ? openPublishedPage(current, slug).catch(() => null) : null
    }, [slug])

    // A ticket lasts a minute: each load asks for a fresh one, and the window loads once it is here.
    const showAddress = useCallback((address: string | null) => {
        if (!address) return onUnavailableRef.current()
        setFrame(previous => ({ source: address, key: previous.key + 1 }))
    }, [])

    useEffect(() => {
        if (!ready) return
        let alive = true
        void freshAddress().then(address => alive && showAddress(address))
        return () => {
            alive = false
        }
    }, [ready, freshAddress, showAddress])

    const reload = () => {
        setLoadedKey(null)
        void freshAddress().then(showAddress)
    }

    const open = async () => {
        const address = await freshAddress()
        void openExternalUrl(address ?? url)
    }

    return (
        <View style={{ borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.xs, height: 44, backgroundColor: theme.muted, borderBottomWidth: 1, borderBottomColor: theme.border }}>
                <View accessible accessibilityLabel={t(`access.${access}`, { workspace: workspaceName })}>
                    <Icon name={ACCESS_SYMBOLS[access]} size={14} color={theme.mutedForeground} />
                </View>
                <AppText variant="footnote" medium numberOfLines={1} style={{ flex: 1, fontFamily: fonts.mono }}>
                    {publishedHostOf(url)}
                </AppText>
                <Button size="sm" variant="ghost" iconOnly symbol="rotate-cw" label={t('reload')} onPress={reload} />
                <Button size="sm" variant="ghost" iconOnly symbol="arrow-up-right" label={t('open')} onPress={() => void open()} />
            </View>
            <View style={{ height: Math.min(MAX_PAGE_HEIGHT, Math.round(screenHeight * PAGE_SHARE_OF_SCREEN)), backgroundColor: '#fff' }}>
                {frame.source && (
                    <WebView
                        key={frame.key}
                        source={{ uri: frame.source }}
                        originWhitelist={['https://*', 'http://*']}
                        setSupportMultipleWindows={false}
                        nestedScrollEnabled
                        onLoadEnd={() => setLoadedKey(frame.key)}
                        style={{ flex: 1, backgroundColor: 'transparent' }}
                    />
                )}
                {loadedKey !== frame.key && <Skeleton style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 }} />}
            </View>
        </View>
    )
}
