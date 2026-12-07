'use client'

import { Badge, ScrollFade, StatusDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AlertCircleIcon, AlertTriangleIcon, InfoIcon, PlusIcon } from '@/lib/icons'

const noop = () => {}

function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-3">
            <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h2>
            {children}
        </section>
    )
}

// The pieces every screen is made of, as the kit draws them, so a theme shows on each before it ships.
export function ComponentsPreview() {
    const t = useTranslations('organization.preview.components')
    return (
        <ScrollFade className="h-dvh bg-background text-foreground">
            <main className="grid grid-cols-4 gap-x-8 p-8">
                <div className="col-span-4 mb-6 space-y-1">
                    <h1 className="text-2xl font-medium tracking-tight" style={{ fontFamily: 'var(--font-heading)' }}>
                        {t('title')}
                    </h1>
                    <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
                </div>
                <div className="space-y-6">
                    <Group title={t('buttons')}>
                        <div className="flex flex-wrap gap-2">
                            <Button>
                                <PlusIcon />
                                {t('primary')}
                            </Button>
                            <Button variant="secondary">{t('secondary')}</Button>
                            <Button variant="outline">{t('outline')}</Button>
                            <Button variant="ghost">{t('ghost')}</Button>
                            <Button variant="destructive">{t('destructive')}</Button>
                            <Button disabled>{t('disabled')}</Button>
                        </div>
                    </Group>
                    <Group title={t('cards')}>
                        <Card className="gap-3 py-4">
                            <CardHeader className="px-4">
                                <CardTitle>{t('cardTitle')}</CardTitle>
                                <CardDescription>{t('cardBody')}</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-2 px-4">
                                <div className="flex justify-between text-xs text-muted-foreground">
                                    <span>{t('credit')}</span>
                                    <span className="tabular-nums">62%</span>
                                </div>
                                <Progress value={62} size="md" label={t('credit')} />
                            </CardContent>
                        </Card>
                    </Group>
                </div>
                <div className="space-y-6">
                    <Group title={t('fields')}>
                        <Field label={t('fieldLabel')} htmlFor="preview-field" helperText={t('fieldHint')}>
                            <Input id="preview-field" defaultValue={t('fieldValue')} />
                        </Field>
                        <Field label={t('fieldError')} htmlFor="preview-error" error={t('fieldErrorText')}>
                            <Input id="preview-error" defaultValue="hello@" aria-invalid />
                        </Field>
                    </Group>
                    <Group title={t('text')}>
                        <p className="text-sm">{t('body')}</p>
                        <p className="text-sm text-muted-foreground">{t('muted')}</p>
                        <code className="block rounded-md bg-muted px-2 py-1 font-mono text-xs">{t('code')}</code>
                    </Group>
                </div>
                <div className="space-y-6">
                    <Group title={t('choices')}>
                        <Segmented
                            label={t('choices')}
                            value="week"
                            onChange={noop}
                            options={[
                                { value: 'day', label: t('day') },
                                { value: 'week', label: t('week') },
                                { value: 'month', label: t('month') },
                            ]}
                        />
                        <label className="flex items-center justify-between gap-3 text-sm">
                            {t('toggle')}
                            <Switch defaultChecked />
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                            <Checkbox size="sm" defaultChecked />
                            {t('checkbox')}
                        </label>
                        <Tabs defaultValue="all">
                            <TabsList>
                                <TabsTrigger value="all">{t('tabAll')}</TabsTrigger>
                                <TabsTrigger value="mine">{t('tabMine')}</TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </Group>
                    <Group title={t('statuses')}>
                        <ul className="space-y-2 text-sm">
                            <li className="flex items-center gap-2">
                                <StatusDot tone="success" /> {t('done')}
                            </li>
                            <li className="flex items-center gap-2">
                                <StatusDot tone="brand" pulse /> {t('working')}
                            </li>
                            <li className="flex items-center gap-2">
                                <StatusDot tone="attention" /> {t('needsYou')}
                            </li>
                            <li className="flex items-center gap-2">
                                <StatusDot tone="destructive" /> {t('failed')}
                            </li>
                            <li className="flex items-center gap-2">
                                <Badge size="xs" tone="brand">
                                    {t('badge')}
                                </Badge>
                                <span className="text-brand-text">{t('brandText')}</span>
                            </li>
                        </ul>
                    </Group>
                </div>
                <Group title={t('alerts')}>
                    <div className="space-y-2">
                        <Alert variant="info">
                            <InfoIcon />
                            <AlertTitle>{t('alertInfo')}</AlertTitle>
                        </Alert>
                        <Alert variant="warning">
                            <AlertTriangleIcon />
                            <AlertTitle>{t('alertWarning')}</AlertTitle>
                        </Alert>
                        <Alert variant="danger">
                            <AlertCircleIcon />
                            <AlertTitle>{t('alertError')}</AlertTitle>
                        </Alert>
                    </div>
                </Group>
            </main>
        </ScrollFade>
    )
}
