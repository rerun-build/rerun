import { useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { addOwnKey, addOwnMcpServer } from '@/api/vault'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { IconTile } from '@/components/ui/IconTile'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { TextField } from '@/components/ui/TextField'
import { runVaultConnect } from '@/lib/oauth-connect'
import { FADE_IN } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

export type OwnKind = 'mcp' | 'key'

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const ADDRESS = /^https?:\/\/\S+$/i

const messageOf = (err: unknown) => (err instanceof Error ? err.message : '')

type OwnConnectorSheetProps = {
    caller: Caller | null
    // Under "is added": who may use it, the Vault's own list.
    access: ReactNode
    onAdded: (itemId: string) => void
    onClose: () => void
}

// What the catalog does not have, added to the Vault as the web's "Other" does: a remote MCP server (its
// address, and a header when it takes its key that way, else the browser sign-in it offers), or the key
// of any service, read by the coworkers as a variable of their shell.
export function OwnConnectorSheet({ caller, access, onAdded, onClose }: OwnConnectorSheetProps) {
    const t = useTranslations('mobileConnectors.own')
    const insets = useSafeAreaInsets()
    const [kind, setKind] = useState<OwnKind>('mcp')
    const [name, setName] = useState('')
    const [url, setUrl] = useState('')
    const [header, setHeader] = useState('')
    const [headerValue, setHeaderValue] = useState('')
    const [variable, setVariable] = useState('')
    const [value, setValue] = useState('')
    const [busy, setBusy] = useState(false)
    const [failure, setFailure] = useState<string | null>(null)
    const [added, setAdded] = useState<string | null>(null)

    const headerReady = !header.trim() === !headerValue
    const ready = name.trim().length > 0 && (kind === 'mcp' ? ADDRESS.test(url.trim()) && headerReady : VARIABLE.test(variable.trim()) && value.length > 0)

    const add = async () => {
        if (!caller || !ready) return
        setBusy(true)
        setFailure(null)
        try {
            const result =
                kind === 'mcp'
                    ? await addOwnMcpServer(caller, { name: name.trim(), url: url.trim(), ...(header.trim() ? { headers: [{ name: header.trim(), value: headerValue }] } : {}) })
                    : await addOwnKey(caller, { name: name.trim(), key: variable.trim(), value })
            onAdded(result.itemId)
            if (result.status === 'needs_auth') {
                const signedIn = await runVaultConnect(caller, result.itemId)
                // Kept in the Vault, waiting for its sign-in: not added yet.
                if (signedIn.status === 'error') return setFailure(signedIn.message)
                if (signedIn.status === 'cancelled') return
            }
            setAdded(result.itemId)
        } catch (err) {
            setFailure(messageOf(err))
        } finally {
            setBusy(false)
        }
    }

    return (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg }}>
            <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl }}>
                <SheetHeader title="" onClose={onClose} />
                <View style={{ alignItems: 'center', gap: spacing.sm, marginTop: -spacing.lg }}>
                    <View style={{ transform: [{ scale: 1.4 }], marginBottom: spacing.sm }}>
                        <IconTile symbol={kind === 'mcp' ? 'server' : 'key'} />
                    </View>
                    <AppText accessibilityRole="header" medium style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.5, textAlign: 'center' }}>
                        {added ? t('added', { name: name.trim() }) : t('title')}
                    </AppText>
                    {added && <GlassStatus size="sm" animated />}
                </View>
                {added ? (
                    <Animated.View entering={FADE_IN} style={{ gap: spacing.lg }}>
                        {access}
                        <Button label={t('done')} size="lg" onPress={onClose} />
                    </Animated.View>
                ) : (
                    <Animated.View key={kind} entering={FADE_IN} style={{ gap: spacing.md }}>
                        <SegmentedControl
                            options={[
                                { value: 'mcp', label: t('mcp') },
                                { value: 'key', label: t('key') },
                            ]}
                            value={kind}
                            onChange={next => {
                                setKind(next)
                                setFailure(null)
                            }}
                        />
                        <TextField id="own-name" label={t('name')} value={name} onChangeText={setName} maxLength={80} disabled={busy} />
                        {kind === 'mcp' ? (
                            <>
                                <TextField id="own-url" label={t('url')} placeholder="https://" value={url} onChangeText={setUrl} verbatim disabled={busy} />
                                <TextField id="own-header" label={t('header')} placeholder="Authorization" value={header} onChangeText={setHeader} verbatim maxLength={100} disabled={busy} />
                                {header.trim() ? <TextField id="own-header-value" label={t('headerValue')} value={headerValue} onChangeText={setHeaderValue} secret disabled={busy} /> : null}
                            </>
                        ) : (
                            <>
                                <TextField id="own-variable" label={t('variable')} placeholder="API_KEY" value={variable} onChangeText={setVariable} verbatim maxLength={120} disabled={busy} />
                                <TextField id="own-value" label={t('value')} value={value} onChangeText={setValue} secret disabled={busy} />
                            </>
                        )}
                        <Button label={t('add')} size="lg" onPress={() => void add()} loading={busy} disabled={!ready || busy} />
                    </Animated.View>
                )}
                {failure ? (
                    <AppText variant="footnote" tone="destructive" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                        {failure}
                    </AppText>
                ) : null}
            </View>
        </ScrollView>
    )
}
