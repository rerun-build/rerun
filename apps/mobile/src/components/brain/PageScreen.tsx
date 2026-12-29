import { BRAIN_CARD_TYPES, BRAIN_ENTITY_TYPES, BRAIN_PAGE_TITLE_MAX, latestSaves, memberReadsBrainPage, NOBODY_YET, normalizeBrainTag, parseBrainAuthor, toggleBrainPageReader, type BrainAccessMember, type BrainPage, type BrainPageAccess, type BrainPageReaderKind, type BrainPageType } from '@rerun/contracts'
import { router } from 'expo-router'
import * as Sharing from 'expo-sharing'
import { useLayoutEffect, useRef, useState } from 'react'
import { Alert, Pressable, TextInput, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { ApiError, type Caller } from '@/api/client'
import { brainPageFile, confirmBrainSections, deleteBrainPage, fetchBrainAccessDirectory, fetchBrainPage, fetchBrainProposals, saveBrainPage, setBrainPageAccess, setBrainPageMeta } from '@/api/brain'
import { useCan } from '@/auth/AuthProvider'
import { blocksOf, markdownOf, withPageLinks } from '@/components/brain/brain-model'
import { useBlockEditor } from '@/components/brain/BlockEditor'
import { BRAIN, BrainHeader, BrainScroll, Chip, EmptyState, PageIcon, PropRow } from '@/components/brain/BrainParts'
import { RowsSkeleton } from '@/components/brain/BrainScreen'
import { createPageSaver, type Draft, type PageSaver } from '@/components/brain/page-autosave'
import { useCaller } from '@/auth/useCaller'
import { putBrain, refreshBrain, useBrain, useBrainRead } from '@/components/brain/useBrain'
import { Markdown } from '@/components/chat/Markdown'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { CircleTrigger, MenuItem, MenuSection, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import { PillButton } from '@/components/ui/PillButton'
import { promptText } from '@/components/ui/system-dialogs'
import { minutesSince } from '@/components/home/board'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const AUTOSAVE_MS = 1500

type PageAnswer = Awaited<ReturnType<typeof saveBrainPage>>

const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409

// A page of the Brain, drawn like a Notion page on iOS: its type, a large title, its properties, its
// text. A tap in the text edits it in place, saved on its own a moment after each change. No slug: a new
// page, filed under `box` when given.
export function PageScreen({ slug: given, box }: { slug: string | null; box?: string }) {
    const t = useTranslations('mobileBrain.page')
    const tBrain = useTranslations('mobileBrain')
    const tCommon = useTranslations('mobileCommon')
    const theme = useTheme()
    const caller = useCaller()
    const brain = useBrain()
    const creating = given === null
    const [slug, setSlug] = useState<string | null>(given)
    const read = useBrainRead(slug ? `page:${slug}` : null, current => fetchBrainPage(current, slug!))
    const proposals = useBrainRead('proposals', fetchBrainProposals)
    const overview = brain.value?.available ? brain.value : null
    const [newBox, setNewBox] = useState<string | null>(box ?? null)
    const [draft, setDraft] = useState<Draft | null>(creating ? { title: '', type: 'note', blocks: [] } : null)
    const [status, setStatus] = useState<'idle' | 'saving' | 'conflict' | 'failed'>('idle')
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const page = read.value?.page ?? null
    const timeAgo = useTimeAgo()

    // What the saver asks for when it writes, as it is then rather than when the draft was opened.
    const live = useRef({ caller, pages: overview?.pages ?? [], box: newBox })
    useLayoutEffect(() => {
        live.current = { caller, pages: overview?.pages ?? [], box: newBox }
    })
    const makeSaver = (origin: BrainPage | null) =>
        createPageSaver<PageAnswer>({
            origin,
            takenSlugs: () => new Set(live.current.pages.map(entry => entry.slug)),
            spaceId: () => live.current.box,
            untitled: t('untitled'),
            write: (target, body) => saveBrainPage(live.current.caller!, target, body),
            isConflict,
        })
    // Made when the draft opens: on the first keystroke of a new page.
    const saver = useRef<PageSaver<PageAnswer> | null>(null)

    const titleOf = (target: string) => overview?.pages.find(entry => entry.slug === target)?.title
    const proposal = slug ? proposals.value?.find(entry => entry.slug === slug && entry.mode === 'edit') : undefined
    const boxName = (spaceId: string | null) => (spaceId ? (overview?.boxes.find(entry => entry.id === spaceId)?.name ?? tBrain('untitledBox')) : tBrain('everyone'))
    const filedIn = slug ? (page?.spaceId ?? null) : newBox

    // True once what the draft holds is written, or had nothing to write.
    const persist = async (writer: PageSaver<PageAnswer>, next: Draft, final: boolean): Promise<boolean> => {
        if (!caller) return false
        setStatus('saving')
        const outcome = await writer.save(next, final)
        if (outcome.kind === 'saved') {
            putBrain(caller, `page:${outcome.slug}`, outcome.answer)
            setSlug(outcome.slug)
            void brain.reload()
        }
        setStatus(outcome.kind === 'conflict' ? 'conflict' : outcome.kind === 'failed' ? 'failed' : 'idle')
        return outcome.kind === 'saved' || outcome.kind === 'unchanged'
    }

    const change = (next: Draft) => {
        setDraft(next)
        if (timer.current) clearTimeout(timer.current)
        if (creating && !saver.current) saver.current = makeSaver(null)
        const current = saver.current
        if (current?.changed(next)) timer.current = setTimeout(() => void persist(current, next, false), AUTOSAVE_MS)
    }

    const startEditing = () => {
        if (draft || !page) return
        saver.current = makeSaver(page)
        setDraft({ title: page.title, type: page.type, blocks: blocksOf(page.content) })
    }
    const leaveEditor = () => {
        const written = saver.current?.slug()
        setDraft(null)
        saver.current = null
        if (creating && !written) router.back()
    }

    // A save that does not land keeps the draft open, under the banner that says so, unless the person
    // chooses to close without it: a save that can never land must not hold them in the editor. Back from a
    // new page that has a title but no text yet gives it up rather than write an empty page; Done writes it.
    const stopEditing = async ({ leaving }: { leaving: boolean }) => {
        if (timer.current) clearTimeout(timer.current)
        const current = saver.current
        if (leaving && current && !current.slug() && draft && !markdownOf(draft.blocks).trim()) return leaveEditor()
        if (draft && current && !(await persist(current, draft, true))) {
            Alert.alert(tCommon('errors.generic'), undefined, [
                { text: tCommon('actions.cancel'), style: 'cancel' },
                {
                    text: tCommon('actions.close'),
                    style: 'destructive',
                    onPress: () => {
                        setStatus('idle')
                        leaveEditor()
                    },
                },
            ])
            return
        }
        leaveEditor()
    }

    const reloadAfterConflict = async () => {
        setDraft(null)
        saver.current = null
        setStatus('idle')
        if (caller && slug) await refreshBrain(caller, `page:${slug}`, current => fetchBrainPage(current, slug))
    }

    const setType = (type: BrainPageType) => {
        if (draft) return change({ ...draft, type })
        if (page) void persist(makeSaver(page), { title: page.title, type, blocks: blocksOf(page.content) }, true)
    }

    // A change of the page's properties: the page it answers replaces the one on show.
    const attempt = async (run: (current: Caller, target: string) => Promise<{ page: BrainPage }>) => {
        if (!caller || !slug) return
        try {
            putBrain(caller, `page:${slug}`, await run(caller, slug))
            void brain.reload()
        } catch {
            setStatus('failed')
        }
    }

    const chooseReaders = useCan('brain.approve')
    const accessDirectory = useBrainRead(overview?.pageAccessAvailable && page ? 'access-directory' : null, fetchBrainAccessDirectory)
    // Shown at once and kept until the newest save answers, so the next tick starts from it; each save
    // waits for the one before. Wrapped: `null` is the whole workspace.
    const [asked, setAsked] = useState<{ access: BrainPageAccess } | null>(null)
    const [saveAccess] = useState(latestSaves)
    const access = asked ? asked.access : (page?.access ?? null)
    const setAccess = (next: BrainPageAccess) => {
        if (!caller || !slug) return
        setAsked({ access: next })
        void saveAccess(() => setBrainPageAccess(caller, slug, next)).then(
            saved => {
                if (saved.superseded) return
                putBrain(caller, `page:${slug}`, saved.value)
                setAsked(null)
                void brain.reload()
            },
            () => {
                setAsked(null)
                setStatus('failed')
            }
        )
    }
    const toggleReader = (kind: BrainPageReaderKind, id: string) => setAccess(toggleBrainPageReader(access, kind, id))

    const fileIn = (spaceId: string | null) => (slug ? void attempt((current, target) => setBrainPageMeta(current, target, { spaceId })) : setNewBox(spaceId))

    const addTag = () =>
        promptText({
            title: t('addTag'),
            onSubmit: value => {
                const tag = normalizeBrainTag(value)
                if (!tag || !page) return
                void attempt((current, target) => setBrainPageMeta(current, target, { tags: [...page.tags, tag] }))
            },
        })

    const download = () => {
        if (!page) return
        brainPageFile(page)
            .then(uri => Sharing.shareAsync(uri, { mimeType: 'text/markdown', UTI: 'net.daringfireball.markdown' }))
            .catch(() => Alert.alert(tCommon('errors.generic')))
    }

    const confirm = () => void attempt((current, target) => confirmBrainSections(current, target, null))

    const remove = () =>
        page &&
        Alert.alert(t('deleteTitle', { title: page.title }), t('deleteBody'), [
            { text: t('cancel'), style: 'cancel' },
            {
                text: t('delete'),
                style: 'destructive',
                onPress: async () => {
                    if (!caller || !slug) return
                    try {
                        await deleteBrainPage(caller, slug)
                    } catch {
                        return setStatus('failed')
                    }
                    void brain.reload()
                    router.back()
                },
            },
        ])

    const editing = draft !== null
    const editor = useBlockEditor({ blocks: draft?.blocks ?? [], onChange: blocks => draft && change({ ...draft, blocks }), pages: overview?.pages.filter(entry => entry.slug !== slug) ?? [] })
    const type = draft?.type ?? page?.type ?? 'note'
    const author = page ? parseBrainAuthor(page.createdBy ?? page.updatedBy) : null

    if (slug && !page) {
        return (
            <View style={{ flex: 1 }}>
                <BrainScroll>{read.failed ? <EmptyState icon="file-text" title={tBrain('loadFailed')} /> : <RowsSkeleton />}</BrainScroll>
                <BrainHeader onBack={() => router.back()} />
            </View>
        )
    }

    return (
        <View style={{ flex: 1 }}>
            <BrainScroll bottom={editing ? 80 : 0}>
                <View style={{ paddingHorizontal: BRAIN.gutter }}>
                    {status === 'conflict' && (
                        <Pressable onPress={() => void reloadAfterConflict()} style={{ marginBottom: spacing.sm, borderRadius: 16, padding: spacing.md, backgroundColor: theme.muted }}>
                            <AppText variant="footnote">{t('conflict')}</AppText>
                        </Pressable>
                    )}
                    {status === 'failed' && (
                        <Pressable onPress={() => setStatus('idle')} accessibilityRole="button" style={{ marginBottom: spacing.sm, borderRadius: 16, padding: spacing.md, backgroundColor: theme.muted }}>
                            <AppText variant="footnote" tone="destructive">
                                {tCommon('errors.generic')}
                            </AppText>
                        </Pressable>
                    )}
                    {proposal && !editing && (
                        <Pressable onPress={() => router.push('/brain/proposals')} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, borderRadius: 16, paddingHorizontal: spacing.md, paddingVertical: 10, backgroundColor: theme.muted }}>
                            <CoworkerAvatar coworker={{ id: proposal.agentId, kind: 'coworker', status: 'idle' }} size={24} animated={false} />
                            <AppText variant="footnote" numberOfLines={1} style={{ flex: 1 }}>
                                {t('proposalBanner', { name: proposal.agentName })}
                            </AppText>
                            <Icon name="chevron-right" size={13} color={theme.mutedForeground} />
                        </Pressable>
                    )}
                    <View style={{ marginTop: spacing.sm }}>
                        <PageIcon type={type} size={34} />
                    </View>
                    {editing ? (
                        <TextInput value={draft.title} onChangeText={title => change({ ...draft, title: title.slice(0, BRAIN_PAGE_TITLE_MAX) })} maxLength={BRAIN_PAGE_TITLE_MAX} placeholder={t('untitled')} placeholderTextColor={theme.mutedForeground} autoFocus={creating} multiline scrollEnabled={false} style={{ marginTop: spacing.md, padding: 0, fontFamily: fonts.medium, fontSize: 30, lineHeight: 36, color: theme.foreground }} />
                    ) : (
                        <Pressable onPress={startEditing}>
                            <AppText variant="largeTitle" style={{ marginTop: spacing.md }}>
                                {page?.title}
                            </AppText>
                        </Pressable>
                    )}

                    <View style={{ marginTop: spacing.lg }}>
                        {overview && overview.boxes.length > 0 && (page || creating) && (
                            <PropRow icon="box" label={t('box')}>
                                <NativeMenu label={t('box')} trigger={<AppText variant="callout">{boxName(filedIn)}</AppText>}>
                                    <MenuToggle label={tBrain('everyone')} isOn={filedIn === null} onChange={() => fileIn(null)} />
                                    <MenuSection>
                                        {overview.boxes.map(entry => (
                                            <MenuToggle key={entry.id} label={entry.name ?? tBrain('untitledBox')} isOn={filedIn === entry.id} onChange={() => fileIn(entry.id)} />
                                        ))}
                                    </MenuSection>
                                </NativeMenu>
                            </PropRow>
                        )}
                        {page && (
                            <PropRow icon="tag" label={t('tags')}>
                                {page.tags.map(tag => (
                                    <Chip key={tag} label={`#${tag}`} />
                                ))}
                                <Pressable onPress={addTag} accessibilityRole="button" accessibilityLabel={t('addTag')} hitSlop={6}>
                                    <Icon name="plus" size={16} color={theme.mutedForeground} />
                                </Pressable>
                            </PropRow>
                        )}
                        {author && (
                            <PropRow icon="user" label={t('addedBy')}>
                                <AppText variant="callout">{authorLabel(author, tBrain)}</AppText>
                            </PropRow>
                        )}
                        {page && overview && accessDirectory.value && <AccessRow access={access} overview={overview} members={accessDirectory.value.members} onToggle={chooseReaders ? toggleReader : undefined} onEveryone={() => setAccess(access === null ? NOBODY_YET : null)} />}
                        <PropRow icon="type" label={t('type')}>
                            <NativeMenu
                                label={t('type')}
                                trigger={
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <PageIcon type={type} size={15} />
                                        <AppText variant="callout">{tBrain(`types.${type}`)}</AppText>
                                    </View>
                                }
                            >
                                <MenuSection>
                                    {BRAIN_CARD_TYPES.map(entry => (
                                        <MenuToggle key={entry} label={tBrain(`types.${entry}`)} isOn={entry === type} onChange={() => setType(entry)} />
                                    ))}
                                </MenuSection>
                                <MenuSection>
                                    {BRAIN_ENTITY_TYPES.map(entry => (
                                        <MenuToggle key={entry} label={tBrain(`types.${entry}`)} isOn={entry === type} onChange={() => setType(entry)} />
                                    ))}
                                </MenuSection>
                            </NativeMenu>
                        </PropRow>
                        {page && page.sources.length > 0 && (
                            <PropRow icon="link" label={t('sources')}>
                                {page.sources.map(source => (
                                    <Chip key={source} label={source.replace(/^https?:\/\//, '')} />
                                ))}
                            </PropRow>
                        )}
                        {page && page.unconfirmed.length > 0 && (
                            <PropRow icon="triangle-alert" label={t('toVerify')}>
                                {page.unconfirmed.map(section => (
                                    <Chip key={section} label={section} tone="warning" />
                                ))}
                                <PillButton label={t('confirm')} variant="secondary" onPress={confirm} />
                            </PropRow>
                        )}
                        {page && (
                            <PropRow icon="clock" label={t('modified')}>
                                <AppText variant="callout" tone="muted">
                                    {timeAgo(minutesSince(page.updatedAt) ?? 0)}
                                </AppText>
                            </PropRow>
                        )}
                    </View>

                    <View style={{ height: 1, backgroundColor: theme.border, marginVertical: spacing.lg }} />

                    {editing ? (
                        editor.fields
                    ) : (
                        <Pressable onPress={startEditing} style={{ minHeight: 120 }}>
                            {page?.content.trim() ? <Markdown text={withPageLinks(page.content, titleOf)} onPageLink={target => router.push({ pathname: '/brain/page/[slug]', params: { slug: target } })} /> : <AppText variant="body" tone="muted">{t('emptyBody')}</AppText>}
                        </Pressable>
                    )}

                    {page && page.backlinks.length > 0 && !editing && <Backlinks links={page.backlinks} />}
                </View>
            </BrainScroll>

            {editing && editor.bar}
            <BrainHeader
                onBack={() => (editing ? void stopEditing({ leaving: true }) : router.back())}
                title={status === 'saving' ? t('saving') : undefined}
                trailing={
                    editing ? (
                        <PillButton label={t('done')} variant="secondary" onPress={() => void stopEditing({ leaving: false })} />
                    ) : (
                        page &&
                        slug && (
                            <>
                                <GlassButton symbol="history" label={t('history')} onPress={() => router.push({ pathname: '/brain/history/[slug]', params: { slug } })} />
                                <NativeMenu glass="circle" label={t('more')} trigger={<CircleTrigger symbol="ellipsis" />}>
                                    <MenuItem label={t('history')} icon="history" onPress={() => router.push({ pathname: '/brain/history/[slug]', params: { slug } })} />
                                    <MenuItem label={t('download')} icon="download" onPress={download} />
                                    <MenuSection>
                                        <MenuItem label={t('delete')} icon="trash" destructive onPress={remove} />
                                    </MenuSection>
                                </NativeMenu>
                            </>
                        )
                    )
                }
            />
        </View>
    )
}

type Translate = ReturnType<typeof useTranslations<'mobileBrain'>>

export function authorLabel(author: ReturnType<typeof parseBrainAuthor>, t: Translate): string {
    switch (author.kind) {
        case 'seed':
            return t('authors.website')
        case 'user':
            return author.email
        case 'agent':
        case 'routine':
            return `@${author.handle}`
        case 'other':
            return author.text
    }
}

function Backlinks({ links }: { links: BrainPage['backlinks'] }) {
    const t = useTranslations('mobileBrain.page')
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    return (
        <View style={{ marginTop: spacing.xxl, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.sm }}>
            <Pressable onPress={() => setOpen(value => !value)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 40 }}>
                <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} color={theme.mutedForeground} />
                <AppText variant="footnote" tone="muted">
                    {t('backlinks', { count: links.length })}
                </AppText>
            </Pressable>
            {open &&
                links.map(link => (
                    <Pressable key={link.slug} onPress={() => router.push({ pathname: '/brain/page/[slug]', params: { slug: link.slug } })} accessibilityRole="link" style={{ height: 40, justifyContent: 'center', paddingStart: spacing.xl }}>
                        <AppText variant="callout" style={{ textDecorationLine: 'underline' }}>
                            {link.title}
                        </AppText>
                    </Pressable>
                ))}
        </View>
    )
}

type Overview = Extract<NonNullable<ReturnType<typeof useBrain>['value']>, { available: true }>

// Who reads the page: the whole workspace, or the members, Boxes and coworkers ticked. A member or a
// coworker a ticked Box already lets in, and a member who reads every page, show ticked with why.
function AccessRow({ access, overview, members, onToggle, onEveryone }: { access: BrainPageAccess; overview: Overview; members: BrainAccessMember[]; onToggle?: (kind: BrainPageReaderKind, id: string) => void; onEveryone: () => void }) {
    const t = useTranslations('mobileBrain.page.access')
    const tBrain = useTranslations('mobileBrain')
    const names = access && [...members.filter(member => access.members.includes(member.id)).map(member => member.name), ...overview.boxes.filter(box => access.boxes.includes(box.id)).map(box => box.name ?? tBrain('untitledBox')), ...overview.coworkers.filter(coworker => access.coworkers.includes(coworker.id)).map(coworker => coworker.name)]
    const label = access === null ? t('everyone') : names?.join(', ') || t('nobody')
    const viaBox = (spaceId: string | null) => !!access && !!spaceId && access.boxes.includes(spaceId)
    return (
        <PropRow icon="lock" label={t('label')}>
            {onToggle ? (
                <NativeMenu label={t('label')} trigger={<AppText variant="callout" numberOfLines={2}>{label}</AppText>}>
                    <MenuToggle label={t('everyone')} isOn={access === null} onChange={onEveryone} />
                    {overview.boxes.length > 0 && (
                        <MenuSection title={tBrain('boxes')}>
                            {overview.boxes.map(box => (
                                <MenuToggle key={box.id} label={box.name ?? tBrain('untitledBox')} isOn={access === null || access.boxes.includes(box.id)} onChange={() => access !== null && onToggle('boxes', box.id)} />
                            ))}
                        </MenuSection>
                    )}
                    <MenuSection title={t('members')}>
                        {members.map(member => {
                            const given = member.readsAll || (!!access && !access.members.includes(member.id) && memberReadsBrainPage(access, member))
                            return <MenuToggle key={member.id} label={member.name} subtitle={given ? (member.readsAll ? t('readsAll') : t('viaBox')) : undefined} isOn={access === null || given || access.members.includes(member.id)} onChange={() => access !== null && !given && onToggle('members', member.id)} />
                        })}
                    </MenuSection>
                    {overview.coworkers.length > 0 && (
                        <MenuSection title={t('coworkers')}>
                            {overview.coworkers.map(coworker => {
                                const given = viaBox(coworker.spaceId)
                                return <MenuToggle key={coworker.id} label={coworker.name} subtitle={given ? t('viaBox') : undefined} isOn={access === null || given || access.coworkers.includes(coworker.id)} onChange={() => access !== null && !given && onToggle('coworkers', coworker.id)} />
                            })}
                        </MenuSection>
                    )}
                </NativeMenu>
            ) : (
                <AppText variant="callout">{label}</AppText>
            )}
        </PropRow>
    )
}
