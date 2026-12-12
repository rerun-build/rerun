import { cellText, humanizeTableName, type CoworkerTable as CoworkerTableView, type TableTarget } from '@rerun/contracts'
import { router } from 'expo-router'
import { Fragment, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { LoadFailed } from './CoworkerPage'

type CoworkerTableProps = {
    table: string
    // Null while on its way.
    view: CoworkerTableView | null
    failed?: boolean
}

const fieldText = (value: unknown) => (value == null || value === '' ? '—' : cellText(value))

// A row reads by its first column that holds words, the way a person would name it.
function rowTitleColumn(view: CoworkerTableView): string | undefined {
    return view.columns.find(column => view.rows.some(row => typeof row[column] === 'string' && Number.isNaN(Number(row[column])))) ?? view.columns[0]
}

function Summary({ view }: { view: CoworkerTableView }) {
    const t = useTranslations('mobileCards.table')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs }}>
            <AppText variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                {t('rowsAndColumns', { rows: view.total, columns: view.columns.length })}
            </AppText>
            {view.scope === 'shared' && <Badge size="xs" label={t('boxDatabase')} tone="cyan" />}
        </View>
    )
}

function TableSkeleton() {
    return (
        <Card>
            {[0, 1, 2, 3].map(index => (
                <Fragment key={index}>
                    {index > 0 && <Separator />}
                    <View style={{ padding: spacing.lg, gap: 6 }}>
                        <Skeleton style={{ width: [160, 120, 180, 140][index], height: 14 }} />
                        <Skeleton style={{ width: 90, height: 12 }} />
                    </View>
                </Fragment>
            ))}
        </Card>
    )
}

function RecordFields({ view, row, skip }: { view: CoworkerTableView; row: Record<string, unknown>; skip?: string }) {
    const columns = view.columns.filter(column => column !== skip)
    return (
        <>
            {columns.map((column, index) => (
                <Fragment key={column}>
                    {index > 0 && <Separator />}
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                        <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ width: '38%' }}>
                            {column}
                        </AppText>
                        <AppText variant="footnote" style={{ flex: 1, textAlign: 'right' }}>
                            {fieldText(row[column])}
                        </AppText>
                    </View>
                </Fragment>
            ))}
        </>
    )
}

// Each row by its name and one detail, opening on all its fields in place.
function Rows({ view }: { view: CoworkerTableView }) {
    const theme = useTheme()
    const [openRow, setOpenRow] = useState<number | null>(null)
    const titleColumn = rowTitleColumn(view)
    const detailColumn = view.columns.find(column => column !== titleColumn && column !== 'id')
    return (
        <Card>
            {view.rows.map((row, index) => {
                const open = openRow === index
                return (
                    <Fragment key={index}>
                        {index > 0 && <Separator />}
                        <Pressable onPress={() => setOpenRow(open ? null : index)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                <AppText variant="body" numberOfLines={1}>
                                    {titleColumn ? fieldText(row[titleColumn]) : String(index + 1)}
                                </AppText>
                                {detailColumn && (
                                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                                        {fieldText(row[detailColumn])}
                                    </AppText>
                                )}
                            </View>
                            <Icon name="chevron-right" size={12} bold color={theme.mutedForeground} style={open ? { transform: [{ rotate: '90deg' }] } : undefined} />
                        </Pressable>
                        {open && (
                            <View style={{ backgroundColor: theme.muted }}>
                                <RecordFields view={view} row={row} skip={titleColumn} />
                            </View>
                        )}
                    </Fragment>
                )
            })}
        </Card>
    )
}

function Body({ view, failed }: Omit<CoworkerTableProps, 'table'>) {
    const t = useTranslations('mobileCards.table')
    if (!view) return failed ? <LoadFailed /> : <TableSkeleton />
    if (view.rows.length === 0) {
        return (
            <AppText variant="footnote" tone="muted" style={{ textAlign: 'center', paddingVertical: spacing.xxl }}>
                {t('empty')}
            </AppText>
        )
    }
    return (
        <>
            <Summary view={view} />
            <Rows view={view} />
            {view.rows.length < view.total && (
                <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                    {t('partial', { shown: view.rows.length, total: view.total })}
                </AppText>
            )}
        </>
    )
}

// The rows of a table a coworker keeps, in a sheet over the chat where it created, filled or showed it.
export function CoworkerTable(props: CoworkerTableProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xs }}>
                <Icon name="table" size={15} color={theme.mutedForeground} />
                <AppText variant="headline" numberOfLines={1} style={{ flex: 1 }}>
                    {humanizeTableName(props.table)}
                </AppText>
            </View>
            <Body {...props} />
        </ScrollView>
    )
}

// Opened over the chat that named the table: from its card, or from the step that created, filled or read it.
export function openCoworkerTable(agentId: string, target: Pick<TableTarget, 'table' | 'scope'>) {
    router.push({ pathname: '/coworker/[id]/table', params: { id: agentId, table: target.table, scope: target.scope } })
}
