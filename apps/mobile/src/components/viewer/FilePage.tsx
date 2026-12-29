import { isVideoFileName } from '@rerun/contracts'
import { File } from 'expo-file-system'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { filePreviewOf } from '@/components/viewer/file-preview'
import { MediaPage } from '@/components/viewer/MediaPage'
import { textPageHtml } from '@/components/viewer/text-page'

// Below the viewer's close button, title and counter.
const HEADER_ROOM = 64

// A file that is not a photo, read from its copy in the cache: a video or an audio file plays in the
// phone's player, built only for the page on screen and its neighbours so a set of videos does not hold
// every decoder at once; the rest goes to a web view, where iOS draws PDFs, text, spreadsheets and office
// documents and Android web pages and text (see filePreviewOf). What it cannot draw or play says so, the
// share sheet stays a tap away; a download that failed says so too, and offers to try again.
export function FilePage({ url, name, active, nearby, load }: { url: string; name: string; active: boolean; nearby: boolean; load: () => Promise<string> }) {
    const t = useTranslations('mobileCommon')
    const { width, height } = useWindowDimensions()
    const insets = useSafeAreaInsets()
    const [uri, setUri] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    const [downloadFailed, setDownloadFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const preview = filePreviewOf(name)
    // Downloaded once per file and per try: the loader is rebuilt on every render of the viewer.
    const loadRef = useRef(load)
    useEffect(() => {
        loadRef.current = load
    })

    useEffect(() => {
        let alive = true
        loadRef
            .current()
            .then(local => alive && setUri(local))
            .catch(() => alive && setDownloadFailed(true))
        return () => {
            alive = false
        }
    }, [url, attempt])

    const retry = () => {
        setDownloadFailed(false)
        setAttempt(count => count + 1)
    }

    const source = useMemo(() => {
        if (!uri) return null
        if (preview !== 'text') return { uri }
        try {
            return { html: textPageHtml(new File(uri).textSync()) }
        } catch {
            return null
        }
    }, [uri, preview])

    const noPreview = failed || preview === 'none' || (uri && !source)
    if (noPreview || downloadFailed) {
        return (
            <View style={{ width, height, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 32 }}>
                <Icon name="file" size={28} color="#a1a1a1" />
                <AppText variant="callout" numberOfLines={2} style={{ color: '#ffffff', textAlign: 'center' }}>
                    {name}
                </AppText>
                <AppText variant="footnote" style={{ color: '#a1a1a1', textAlign: 'center' }}>
                    {noPreview ? t('viewer.noPreview') : t('viewer.downloadFailed')}
                </AppText>
                {!noPreview && (
                    <View style={{ marginTop: 8 }}>
                        <PillButton label={t('viewer.retry')} variant="secondary" onPress={retry} />
                    </View>
                )}
            </View>
        )
    }
    // A video left to the web view (a WebM on iOS) starts on its own, full screen, as soon as it loads.
    const waiting = preview === 'media' ? !nearby : isVideoFileName(name) && !active
    if (!uri || !source || waiting) {
        return (
            <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color="#ffffff" />
            </View>
        )
    }
    if (preview === 'media') {
        return (
            <View style={{ width, height, paddingTop: insets.top + HEADER_ROOM, paddingBottom: insets.bottom }}>
                <MediaPage uri={uri} active={active} onError={() => setFailed(true)} />
            </View>
        )
    }
    const folder = uri.slice(0, uri.lastIndexOf('/') + 1)
    return (
        <View style={{ width, height, paddingTop: insets.top + HEADER_ROOM, paddingBottom: insets.bottom }}>
            <WebView source={source} originWhitelist={['*']} allowingReadAccessToURL={folder} allowFileAccess style={{ flex: 1, backgroundColor: '#ffffff' }} onError={() => setFailed(true)} />
        </View>
    )
}
