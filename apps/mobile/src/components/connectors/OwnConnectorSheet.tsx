import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, TextInput, View, type ViewInstance } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'
import { API_METHODS, type AddVaultApiInputView, type ApiMethod } from '@rerun/contracts'

import type { Caller } from '@/api/client'
import { addOwnApi, addOwnKey, addOwnMcpServer } from '@/api/vault'
import { useKeyboardUp } from '@/components/layout/useKeyboardUp'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { IconTile } from '@/components/ui/IconTile'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { TextField } from '@/components/ui/TextField'
import { runVaultConnect } from '@/lib/oauth-connect'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

export type OwnKind = 'mcp' | 'key' | 'api'
type ApiAuthMode = AddVaultApiInputView['auth']['mode']

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/
const ADDRESS = /^https?:\/\/\S+$/i
// An https address with no credentials, query nor fragment, as the hub takes it.
const API_ADDRESS = /^https:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/i

const KIND_SYMBOL = { mcp: 'server', key: 'key', api: 'globe' } as const

// The methods an API allows, each one switched on or off; their order stays the one of the list.
function MethodChips({ methods, onChange, disabled }: { methods: ApiMethod[]; onChange: (methods: ApiMethod[]) => void; disabled: boolean }) {
    const theme = useTheme()
    const toggle = (method: ApiMethod) => onChange(methods.includes(method) ? methods.filter(item => item !== method) : API_METHODS.filter(item => item === method || methods.includes(item)))
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {API_METHODS.map(method => {
                const on = methods.includes(method)
                return (
                    <Pressable
                        key={method}
                        onPress={() => toggle(method)}
                        disabled={disabled}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on, disabled }}
                        style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: on ? theme.foreground : theme.border, opacity: pressed ? 0.7 : 1 })}
                    >
                        <AppText variant="footnote" medium={on} tone={on ? 'default' : 'muted'} style={{ fontFamily: fonts.mono }}>
                            {method}
                        </AppText>
                    </Pressable>
                )
            })}
        </View>
    )
}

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
// of any service, read by the coworkers as a variable of their shell, or an API they call without a
// shell, its credentials added by the box and never shown to them.
export function OwnConnectorSheet({ caller, access, onAdded, onClose }: OwnConnectorSheetProps) {
    const t = useTranslations('mobileConnectors.own')
    const insets = useSafeAreaInsets()
    const scroll = useRef<ScrollViewInstance>(null)
    const form = useRef<ViewInstance>(null)
    const { androidRoom } = useKeyboardUp(scroll)
    const [kind, setKind] = useState<OwnKind>('mcp')
    const [name, setName] = useState('')
    const [url, setUrl] = useState('')
    const [header, setHeader] = useState('')
    const [headerValue, setHeaderValue] = useState('')
    const [variable, setVariable] = useState('')
    const [value, setValue] = useState('')
    const [methods, setMethods] = useState<ApiMethod[]>(['GET'])
    const [authMode, setAuthMode] = useState<ApiAuthMode>('basic')
    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [token, setToken] = useState('')
    const [busy, setBusy] = useState(false)
    const [failure, setFailure] = useState<string | null>(null)
    const [added, setAdded] = useState<string | null>(null)

    const headerReady = !header.trim() === !headerValue
    const credentialsReady = authMode === 'none' || (authMode === 'bearer' ? token.length > 0 : username.length > 0 || password.length > 0)
    const kindReady = { mcp: ADDRESS.test(url.trim()) && headerReady, key: VARIABLE.test(variable.trim()) && value.length > 0, api: API_ADDRESS.test(url.trim()) && methods.length > 0 && credentialsReady }
    const ready = name.trim().length > 0 && kindReady[kind]

    const apiAuth = (): AddVaultApiInputView['auth'] => {
        if (authMode === 'basic') return { mode: 'basic', username, password }
        if (authMode === 'bearer') return { mode: 'bearer', token }
        return { mode: 'none' }
    }
    const addOne = (current: Caller) => {
        if (kind === 'mcp') return addOwnMcpServer(current, { name: name.trim(), url: url.trim(), ...(header.trim() ? { headers: [{ name: header.trim(), value: headerValue }] } : {}) })
        if (kind === 'api') return addOwnApi(current, { name: name.trim(), baseUrl: url.trim(), methods, auth: apiAuth() })
        return addOwnKey(current, { name: name.trim(), key: variable.trim(), value })
    }

    const add = async () => {
        if (!caller || !ready) return
        setBusy(true)
        setFailure(null)
        try {
            const result = await addOne(caller)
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

    // On Android the field being typed in is brought above the keyboard, the room under the form now there.
    useEffect(() => {
        const field = TextInput.State.currentlyFocusedInput()
        if (!androidRoom || !field || !form.current) return
        field.measureLayout(form.current, (_x, y, _width, height) => {
            scroll.current?.measureInWindow((_sx, _sy, _sw, sheetHeight) => {
                scroll.current?.scrollTo({ y: Math.max(0, spacing.xl + y + height + spacing.lg - (sheetHeight - androidRoom)), animated: true })
            })
        })
    }, [androidRoom])

    return (
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg + androidRoom }}>
            <View ref={form} style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl }}>
                <SheetHeader title="" onClose={onClose} />
                <View style={{ alignItems: 'center', gap: spacing.sm, marginTop: -spacing.lg }}>
                    <View style={{ transform: [{ scale: 1.4 }], marginBottom: spacing.sm }}>
                        <IconTile symbol={KIND_SYMBOL[kind]} />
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
                                { value: 'api', label: t('api') },
                            ]}
                            value={kind}
                            onChange={next => {
                                setKind(next)
                                setFailure(null)
                            }}
                        />
                        <TextField id="own-name" label={t('name')} value={name} onChangeText={setName} maxLength={80} disabled={busy} />
                        {kind === 'api' ? (
                            <>
                                <TextField id="own-api-url" label={t('apiUrl')} placeholder="https://api.example.com/v1" value={url} onChangeText={setUrl} verbatim disabled={busy} />
                                <AppText variant="footnote" tone="muted">
                                    {t('methods')}
                                </AppText>
                                <MethodChips methods={methods} onChange={setMethods} disabled={busy} />
                                <SegmentedControl
                                    options={[
                                        { value: 'basic', label: t('authBasic') },
                                        { value: 'bearer', label: t('authBearer') },
                                        { value: 'none', label: t('authNone') },
                                    ]}
                                    value={authMode}
                                    onChange={setAuthMode}
                                />
                                {authMode === 'basic' ? (
                                    <Animated.View key="basic" entering={FADE_IN} style={{ gap: spacing.md }}>
                                        <TextField id="own-api-user" label={t('username')} value={username} onChangeText={setUsername} verbatim disabled={busy} />
                                        <TextField id="own-api-pass" label={t('password')} value={password} onChangeText={setPassword} secret disabled={busy} />
                                    </Animated.View>
                                ) : null}
                                {authMode === 'bearer' ? (
                                    <Animated.View key="bearer" entering={FADE_IN}>
                                        <TextField id="own-api-token" label={t('token')} value={token} onChangeText={setToken} secret disabled={busy} />
                                    </Animated.View>
                                ) : null}
                            </>
                        ) : kind === 'mcp' ? (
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
