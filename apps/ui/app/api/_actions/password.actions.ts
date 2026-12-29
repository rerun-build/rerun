'use server'

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@rerun/contracts'
import { passwordOfAccount, setOrganizationPassword } from '@rerun/cloud/organizations.server'

import { hostOrganizationId } from '@/lib/brand/request-site'
import { passwordWriterOf, type OrganizationPassword, type PasswordSave } from '@/lib/auth/organization-password'
import { failure } from '@/lib/i18n/action-error'
import { createClient } from '@/supabase/server'
import { getAuthUser } from '@/supabase/session/getServerSession'

import type { ActionResult } from './space.actions'

// The password of the person signed in, on the address of an organization that lets its clients hold
// one (RER-1878). `password` is null everywhere else: Security shows no Password section.
export async function getPasswordAction(): Promise<ActionResult<{ password: OrganizationPassword | null }>> {
    const [account, organizationId] = await Promise.all([getAuthUser(), hostOrganizationId()])
    if (!account || account.is_anonymous) return failure('signInToEditAccount')
    return { ok: true, password: organizationId ? await passwordOfAccount(account, organizationId) : null }
}

// From a settled session: the address is proven, the second step done if the account has one.
export async function savePasswordAction(password: string): Promise<ActionResult> {
    const [account, organizationId] = await Promise.all([getAuthUser(), hostOrganizationId()])
    if (!account || account.is_anonymous) return failure('signInToEditAccount')
    if (!organizationId) return failure('featureUnavailable')
    if (password.length < PASSWORD_MIN_LENGTH) return failure('passwordTooShort', { min: PASSWORD_MIN_LENGTH })
    if (password.length > PASSWORD_MAX_LENGTH) return failure('passwordTooLong', { max: PASSWORD_MAX_LENGTH })
    const saved = await setOrganizationPassword(account, organizationId, password, passwordWriterOf(await createClient()))
    return saved === 'saved' ? { ok: true } : failure(SAVE_FAILURES[saved])
}

const SAVE_FAILURES = { unavailable: 'featureUnavailable', invalid: 'featureUnavailable', same: 'passwordSame', weak: 'passwordWeak', reauthenticate: 'signInAgainToChangePassword' } as const satisfies Record<Exclude<PasswordSave, 'saved'>, string>
