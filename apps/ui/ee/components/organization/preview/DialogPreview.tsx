'use client'

import type { Brand } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { MailIcon } from '@/lib/icons'

import { AppPreview } from './AppPreview'

const noop = () => {}

// A dialog of the app open over the app, as a client meets one.
export function DialogPreview({ brand, coworkerImageUrls }: { brand: Brand; coworkerImageUrls: string[] }) {
    const t = useTranslations('organization.preview.dialog')
    const tCommon = useTranslations('common')
    return (
        <>
            <AppPreview brand={brand} coworkerImageUrls={coworkerImageUrls} />
            <Dialog open>
                <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
                    <DialogHeaderBar icon={MailIcon} title={t('title')} description={t('description')} />
                    <div className="space-y-4 p-4">
                        <Field label={t('email')} htmlFor="preview-invite">
                            <Input id="preview-invite" defaultValue="lea@northwind.com" />
                        </Field>
                        <Field label={t('role')}>
                            <Segmented
                                label={t('role')}
                                value="member"
                                onChange={noop}
                                options={[
                                    { value: 'member', label: t('member') },
                                    { value: 'admin', label: t('admin') },
                                ]}
                            />
                        </Field>
                    </div>
                    <DialogFooter className="m-0">
                        <Button type="button" variant="outline">
                            {tCommon('cancel')}
                        </Button>
                        <Button type="button">{t('send')}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
