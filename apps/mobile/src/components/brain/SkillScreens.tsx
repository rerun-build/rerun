import { parseBrainAuthor } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, TextInput, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { createBrainSkill, deleteBrainSkill, fetchBrainSkillRevisions, fetchBrainSkills, fetchShareableSkills, setBrainSkillAudience, setBrainSkillJoinLock, shareSkillToBrain, updateBrainSkill } from '@/api/brain'
import { BRAIN, BrainHeader, BrainScroll, BrainSectionHeader, Chip, EmptyState, LargeTitle, PropRow, TreeRow } from '@/components/brain/BrainParts'
import { RowsSkeleton } from '@/components/brain/BrainScreen'
import { authorLabel } from '@/components/brain/PageScreen'
import { useCaller } from '@/auth/useCaller'
import { refreshBrain, useBrain, useBrainRead } from '@/components/brain/useBrain'
import { AppText } from '@/components/ui/AppText'
import { CircleTrigger, MenuItem, MenuSection, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import { PillButton } from '@/components/ui/PillButton'
import { Switch } from '@/components/ui/Switch'
import { TextField } from '@/components/ui/TextField'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

// A skill of the Brain reads like a page: who uses it on top, its instructions under; a tap edits them.
export function SkillScreen({ slug }: { slug: string }) {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    const caller = useCaller()
    const brain = useBrain()
    const tCommon = useTranslations('mobileCommon')
    const view = useBrainRead('skills', fetchBrainSkills)
    const skill = view.value?.skills.find(entry => entry.slug === slug)
    const missing = !skill && (view.value !== null || view.failed)
    const [body, setBody] = useState<string | null>(null)
    const failed = () => Alert.alert(tCommon('errors.generic'))

    // A write that does not land says so and keeps what the person typed.
    const save = async () => {
        if (!caller || body === null || !body.trim()) return setBody(null)
        try {
            await updateBrainSkill(caller, slug, { body })
        } catch {
            return failed()
        }
        setBody(null)
        void view.reload()
        if (view.value?.historyAvailable) void refreshBrain(caller, `skill-revisions:${slug}`, current => fetchBrainSkillRevisions(current, slug))
    }
    const setAudience = async (audience: { boxes: string[]; coworkers: string[] } | null) => {
        if (!caller) return
        try {
            await setBrainSkillAudience(caller, slug, audience)
        } catch {
            return failed()
        }
        void view.reload()
    }
    // On: a coworker outside who uses the skill may add itself to it.
    const setSelfJoin = async (open: boolean) => {
        if (!caller) return
        try {
            await setBrainSkillJoinLock(caller, slug, !open)
        } catch {
            return failed()
        }
        void view.reload()
    }
    const remove = () =>
        Alert.alert(t('skill.deleteTitle', { name: skill?.name ?? slug }), undefined, [
            { text: t('page.cancel'), style: 'cancel' },
            {
                text: t('page.delete'),
                style: 'destructive',
                onPress: async () => {
                    if (!caller) return
                    try {
                        await deleteBrainSkill(caller, slug)
                    } catch {
                        return failed()
                    }
                    void view.reload()
                    void brain.reload()
                    router.back()
                },
            },
        ])

    const audience = skill?.audience ?? null
    const audienceLabel = audience === null ? t('skill.everyone') : [...audience.boxes.map(id => view.value?.boxes.find(box => box.id === id)?.name ?? t('untitledBox')), ...audience.coworkers.map(id => view.value?.coworkers.find(coworker => coworker.id === id)?.name ?? id)].join(', ') || t('skill.nobody')

    return (
        <View style={{ flex: 1 }}>
            <BrainScroll bottom={body !== null ? 300 : 0}>
                {missing ? (
                    <EmptyState icon="layers" title={t('loadFailed')} />
                ) : !skill ? (
                    <RowsSkeleton />
                ) : (
                    <>
                        <LargeTitle title={skill.name} icon="layers" />
                        <View style={{ paddingHorizontal: BRAIN.gutter }}>
                            {skill.description ? (
                                <AppText variant="callout" tone="muted" style={{ paddingBottom: spacing.sm }}>
                                    {skill.description}
                                </AppText>
                            ) : null}
                            <PropRow icon="users" label={t('skill.usedBy')}>
                                {view.value?.audienceAvailable ? (
                                    <NativeMenu label={t('skill.usedBy')} trigger={<AppText variant="callout">{audienceLabel}</AppText>}>
                                        <MenuToggle label={t('skill.everyone')} isOn={audience === null} onChange={() => void setAudience(null)} />
                                        <MenuSection title={t('boxes')}>
                                            {view.value.boxes.map(box => {
                                                const on = audience?.boxes.includes(box.id) ?? false
                                                const next = { boxes: on ? (audience?.boxes ?? []).filter(id => id !== box.id) : [...(audience?.boxes ?? []), box.id], coworkers: audience?.coworkers ?? [] }
                                                return <MenuToggle key={box.id} label={box.name ?? t('untitledBox')} isOn={on} onChange={() => void setAudience(next)} />
                                            })}
                                        </MenuSection>
                                    </NativeMenu>
                                ) : (
                                    <AppText variant="callout">{audienceLabel}</AppText>
                                )}
                            </PropRow>
                            {view.value?.historyAvailable && audience !== null && (
                                <PropRow icon="user-plus" label={t('skill.selfJoin')}>
                                    <Switch value={!skill.joinLocked} onValueChange={open => void setSelfJoin(open)} accessibilityLabel={t('skill.selfJoin')} />
                                </PropRow>
                            )}
                            {skill.author && (
                                <PropRow icon="user" label={t('page.addedBy')}>
                                    <AppText variant="callout">{authorLabel(parseBrainAuthor(skill.author), t)}</AppText>
                                </PropRow>
                            )}
                            <View style={{ height: 1, backgroundColor: theme.border, marginVertical: spacing.lg }} />
                            {body !== null ? (
                                <TextInput value={body} onChangeText={setBody} multiline autoFocus scrollEnabled={false} style={{ padding: 0, fontFamily: fonts.regular, fontSize: 16, lineHeight: 24, color: theme.foreground }} />
                            ) : (
                                <AppText variant="body" onPress={() => setBody(skill.body)}>
                                    {skill.body}
                                </AppText>
                            )}
                        </View>
                    </>
                )}
            </BrainScroll>
            <BrainHeader
                onBack={() => router.back()}
                trailing={
                    body !== null ? (
                        <PillButton label={t('page.done')} variant="secondary" onPress={() => void save()} />
                    ) : skill ? (
                        <NativeMenu glass="circle" label={t('page.more')} trigger={<CircleTrigger symbol="ellipsis" />}>
                            <MenuItem label={t('skill.edit')} icon="pencil" onPress={() => setBody(skill.body)} />
                            {view.value?.historyAvailable && <MenuItem label={t('page.history')} icon="history" onPress={() => router.push({ pathname: '/brain/skill-history/[slug]', params: { slug } })} />}
                            <MenuSection>
                                <MenuItem label={t('page.delete')} icon="trash" destructive onPress={remove} />
                            </MenuSection>
                        </NativeMenu>
                    ) : undefined
                }
            />
        </View>
    )
}

// A skill written for the whole workspace: a name, when to use it, what to do.
export function NewSkillScreen() {
    const t = useTranslations('mobileBrain.newSkill')
    const caller = useCaller()
    const brain = useBrain()
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [body, setBody] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const add = async () => {
        if (!caller) return
        setBusy(true)
        setError(null)
        try {
            const skill = await createBrainSkill(caller, { name: name.trim(), description: description.trim(), body: body.trim() })
            await refreshBrain(caller, 'skills', fetchBrainSkills)
            void brain.reload()
            router.replace({ pathname: '/brain/skill/[slug]', params: { slug: skill.slug } })
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : null)
        } finally {
            setBusy(false)
        }
    }
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll bottom={300}>
                <LargeTitle title={t('title')} />
                <View style={{ paddingHorizontal: BRAIN.gutter, gap: spacing.lg }}>
                    <TextField id="skill-name" label={t('name')} value={name} onChangeText={setName} autoFocus />
                    <TextField id="skill-description" label={t('description')} value={description} onChangeText={setDescription} />
                    <TextField id="skill-body" label={t('body')} value={body} onChangeText={setBody} multiline />
                    {error && (
                        <AppText variant="footnote" tone="destructive">
                            {error}
                        </AppText>
                    )}
                    <PillButton label={t('add')} loading={busy} disabled={!name.trim() || !body.trim()} onPress={() => void add()} />
                </View>
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}

// A coworker's own skill moved into the Brain, for the whole workspace to use.
export function ShareSkillScreen() {
    const t = useTranslations('mobileBrain')
    const tCommon = useTranslations('mobileCommon')
    const caller = useCaller()
    const brain = useBrain()
    const shareable = useBrainRead('shareable', fetchShareableSkills)
    const inBrain = new Set(brain.value?.available ? brain.value.skills.map(skill => skill.slug) : [])
    const [busy, setBusy] = useState<string | null>(null)
    const share = async (agentId: string, slug: string) => {
        if (!caller) return
        setBusy(`${agentId}/${slug}`)
        try {
            await shareSkillToBrain(caller, agentId, slug)
            void refreshBrain(caller, 'skills', fetchBrainSkills)
            void brain.reload()
            void shareable.reload()
        } catch {
            Alert.alert(tCommon('errors.generic'))
        } finally {
            setBusy(null)
        }
    }
    const groups = shareable.value?.filter(group => group.canShare && group.skills.length > 0) ?? null
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={t('shareSkill')} />
                {!groups && <RowsSkeleton />}
                {groups?.length === 0 && <EmptyState icon="layers" title={t('share.empty')} />}
                {groups?.map(group => (
                    <View key={group.coworker.id}>
                        <BrainSectionHeader title={group.coworker.name} />
                        {group.skills.map(skill => (
                            <TreeRow
                                key={skill.slug}
                                icon="layers"
                                title={skill.name}
                                onPress={inBrain.has(skill.slug) || busy ? undefined : () => void share(group.coworker.id, skill.slug)}
                                trailing={inBrain.has(skill.slug) ? <Chip label={t('share.inBrain')} /> : busy === `${group.coworker.id}/${skill.slug}` ? <Chip label="…" /> : undefined}
                            />
                        ))}
                    </View>
                ))}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}
