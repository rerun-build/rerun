import { bestEffort, localPartFromName, settledLocalPart, type Box, type CheckCoworkerAddress, type CoworkerLook } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, type KeyboardEvent, Platform, Pressable, ScrollView, type ScrollViewInstance, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { checkCoworkerAddress, createCoworker, fetchBoard, fetchBoxes } from '@/api/board'
import { listStickerIcons, shrinkStickerPicture } from '@/api/sticker-icons'
import { boxForNewCoworker, manageableBoxes, newCoworkerBlocker } from '@/auth/access'
import { useAuth, useWorkspacePermissions } from '@/auth/AuthProvider'
import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { CoworkerAddressField, useAddressAvailability } from '@/components/coworker/CoworkerAddressField'
import { CoworkerLookFields, hashedLook, previewOf } from '@/components/coworker/CoworkerLookEditor'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { TextField } from '@/components/ui/TextField'
import { webHost } from '@/config/environment'
import { loadHub } from '@/data/hub-store'
import { boardKey } from '@/data/useBoard'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const NAME_MAX = 60

// Up while the name is typed: the buddy shrinks so Create stays above the keyboard. An Android form
// sheet is not resized by the keyboard and `automaticallyAdjustKeyboardInsets` is iOS only: there the
// part of the sheet the keyboard covers is room left under the form, so it scrolls above it. The sheet
// starts under the status bar and runs past the screen's bottom: the keyboard's height alone falls short.
function useKeyboardUp(sheet: RefObject<ScrollViewInstance | null>) {
    const [up, setUp] = useState(false)
    const [androidRoom, setAndroidRoom] = useState(0)
    useEffect(() => {
        const shown = (event: KeyboardEvent) => {
            setUp(true)
            if (Platform.OS !== 'android') return
            const keyboardTop = event.endCoordinates.screenY
            sheet.current?.measureInWindow((_x, y, _width, height) => setAndroidRoom(Math.max(0, y + height - keyboardTop)))
        }
        const hidden = () => {
            setUp(false)
            setAndroidRoom(0)
        }
        const subscriptions = [Keyboard.addListener('keyboardWillShow', shown), Keyboard.addListener('keyboardDidShow', shown), Keyboard.addListener('keyboardWillHide', hidden), Keyboard.addListener('keyboardDidHide', hidden)]
        return () => subscriptions.forEach(subscription => subscription.remove())
    }, [sheet])
    return { up, androidRoom }
}

// Every Box the caller manages, one pill each, the one picked filled: one tap, no menu.
function BoxPills({ boxes, value, onChange, disabled }: { boxes: Box[]; value: string | null; onChange: (id: string) => void; disabled: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.create')
    const tHome = useTranslations('mobileHome')
    return (
        <View style={{ gap: spacing.sm }}>
            <AppText variant="footnote" tone="muted" medium>
                {t('boxLabel')}
            </AppText>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('boxLabel')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {boxes.map(box => {
                    const selected = box.id === value
                    const label = box.name || tHome('untitledBox')
                    const ink = selected ? theme.primaryForeground : theme.foreground
                    return (
                        <Pressable key={box.id} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => onChange(box.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%', height: 40, paddingStart: spacing.md, paddingEnd: spacing.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: selected ? 'transparent' : theme.border, backgroundColor: selected ? theme.primary : theme.card, opacity: pressed ? 0.7 : 1 })}>
                            <Icon name={selected ? 'check' : 'square-dashed'} size={15} bold={selected} color={selected ? ink : theme.mutedForeground} />
                            <AppText variant="callout" medium numberOfLines={1} style={{ color: ink, flexShrink: 1 }}>
                                {label}
                            </AppText>
                        </Pressable>
                    )
                })}
            </View>
        </View>
    )
}

// A new coworker on one page, the way Grok Bot does it: the buddy in large and its die, the colours,
// the materials, the name, the Box among the ones the caller manages, Create. Its chat then opens and it
// introduces itself, three replies under its message. Nothing exists before Create. `box` preselects a Box.
export default function NewCoworker() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { box: preselected } = useLocalSearchParams<{ box?: string }>()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.create')
    const tAccess = useTranslations('mobileCoworker.access')
    const tCommon = useTranslations('mobileCommon')
    const [boxes, setBoxes] = useState<Box[] | null>(null)
    const [boxId, setBoxId] = useState<string | null>(preselected ?? null)
    const [name, setName] = useState('')
    // The coworker does not exist yet: its look is read from an id drawn now, and sent as it is shown.
    const [previewId] = useState(() => `new-${Math.random().toString(36).slice(2)}`)
    const [look, setLook] = useState<CoworkerLook | null>(null)
    const [drawnIcons, setDrawnIcons] = useState<ReadonlyMap<string, string>>(new Map())
    const [creating, setCreating] = useState(false)
    const [failed, setFailed] = useState(false)
    // Undefined while it is read, Create waiting for it. Null when the install sends no mail, or when it
    // could not be read: no address is asked and the hub draws one.
    const [domain, setDomain] = useState<string | null | undefined>(undefined)
    // The address follows the name until it is typed in.
    const [typedLocalPart, setTypedLocalPart] = useState<string | null>(null)
    const scroll = useRef<ScrollViewInstance>(null)
    const { up: typing, androidRoom } = useKeyboardUp(scroll)
    const permissions = useWorkspacePermissions()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    useEffect(() => {
        if (!accessToken || !workspaceId) return
        fetchBoxes({ accessToken, workspaceId })
            .then(list => {
                const manageable = manageableBoxes(list)
                setBoxes(manageable)
                setBoxId(current => boxForNewCoworker(manageable, current))
            })
            .catch(() => setFailed(true))
        checkCoworkerAddress({ accessToken, workspaceId })
            .then(answer => setDomain(answer.domain))
            .catch(() => setDomain(null))
    }, [accessToken, workspaceId])

    const blocked = newCoworkerBlocker({ failed, manageable: boxes, permissions })
    const trimmed = name.trim()
    const worn = look ?? hashedLook(previewId)
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const unreachable = () => Promise.reject(new Error(tCommon('errors.tryAgainShortly')))
    const localPart = settledLocalPart(typedLocalPart ?? (trimmed ? localPartFromName(trimmed) : ''))
    const check = useCallback<CheckCoworkerAddress>(asked => (accessToken && workspaceId ? checkCoworkerAddress({ accessToken, workspaceId }, asked, boxId) : Promise.reject(new Error('signed out'))), [accessToken, workspaceId, boxId])
    const availability = useAddressAvailability(domain ? localPart : '', check)
    const addressReady = domain !== undefined && (!domain || (localPart.length > 0 && availability.status === 'available'))
    const ready = trimmed.length > 0 && boxId !== null && addressReady
    const showsAddress = Boolean(domain) && trimmed.length > 0

    // The address field and its suggestions grow under the name: Create stays above the keyboard.
    useEffect(() => {
        if (typing && showsAddress) scroll.current?.scrollToEnd({ animated: true })
    }, [typing, showsAddress, availability.status, androidRoom])

    const create = async () => {
        if (!caller || !boxId || !ready || creating) return
        Keyboard.dismiss()
        setCreating(true)
        try {
            const created = await createCoworker(caller, { name: trimmed, look: worn, spaceId: boxId, intro: true, ...(domain ? { emailLocalPart: localPart } : {}) })
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            // The looks of the app are read from the board: read again, the chat shows the one picked.
            bestEffort(loadHub(boardKey(caller.workspaceId), () => fetchBoard(caller), undefined, { again: true }), 'mobile.newCoworker.reloadBoard')
            router.replace({ pathname: '/chat/[id]', params: { id: created.sessionId ?? 'new', to: created.agentId } })
        } catch (err) {
            setCreating(false)
            Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
    }

    // A form sheet lays out its scroll view itself: wrapped in a view, it is laid out at no height.
    return (
        <>
            <ScrollView ref={scroll} style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl + androidRoom, gap: spacing.lg }}>
                <SheetHeader title={t('title')} onClose={() => router.back()} />

                {blocked ? (
                    <View style={{ alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xl, paddingHorizontal: spacing.lg }}>
                        <AgentBuddy agentId={previewId} look={previewOf(worn, drawnIcons)} size={96} mood="asleep" />
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {tAccess(blocked, { host: webHost })}
                        </AppText>
                    </View>
                ) : (
                    <>
                        <View pointerEvents={creating ? 'none' : 'auto'} style={{ opacity: creating ? 0.5 : 1 }}>
                            <CoworkerLookFields
                                agentId={previewId}
                                shown={worn}
                                onChange={setLook}
                                compact={typing}
                                mood={trimmed ? 'idle' : 'asleep'}
                                disabled={creating}
                                iconSvgs={drawnIcons}
                                onIconDrawn={(icon, svg) => setDrawnIcons(known => new Map(known).set(icon, svg))}
                                listIcons={(q, offset) => (caller ? listStickerIcons(caller, q, offset) : unreachable())}
                                shrinkPicture={base64 => (caller ? shrinkStickerPicture(caller, base64) : unreachable())}
                            />
                        </View>
                        <TextField id="coworker-name" label={t('nameLabel')} value={name} onChangeText={setName} placeholder={t('namePlaceholder')} maxLength={NAME_MAX} disabled={creating} onSubmit={() => void create()} />
                        {showsAddress && domain && <CoworkerAddressField value={typedLocalPart ?? localPart} onChange={setTypedLocalPart} domain={domain} availability={availability} disabled={creating} onSubmit={() => void create()} />}
                        {boxes && boxes.length > 1 && <BoxPills boxes={boxes} value={boxId} onChange={setBoxId} disabled={creating} />}
                        <PillButton label={creating ? t('creating') : trimmed ? t('createNamed', { name: trimmed }) : t('create')} onPress={() => void create()} loading={creating} disabled={!ready} />
                    </>
                )}
            </ScrollView>
            <SheetChrome />
        </>
    )
}
