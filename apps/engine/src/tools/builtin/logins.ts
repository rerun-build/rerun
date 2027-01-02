import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { VAULT_ENTRY_NAME_MAX } from '@rerun/contracts'
import { agentVariables } from '../../agents/process-env.js'
import { withKeyedLock } from '../../lib/lock.js'
import { sameEmail } from '../../lib/same-email.js'
import type { RunContext } from '../../runtime/context.js'
import { PASSWORD_LENGTH, attachedLogins, loginNamed, loginVariable, newPassword, siteOfLogin, type VaultLoginItem } from '../../vault/logins.js'
import { createVaultItem, deleteVaultItem, listVaultItemsSync } from '../../vault/store.js'
import { auditByCoworker } from '../coworker-audit.js'
import { publicHttpUrl } from '../url.js'
import { variableName } from './computer.js'

// Past it, an account that was never opened has become one that works: only a person removes it.
const DISCARD_WITHIN_MS = 24 * 60 * 60 * 1000

const CREATE_DESCRIPTION =
    'Save in the workspace\'s Vault the login of an account you are about to create on a site, before you send its sign-up form. The engine makes the password itself and never shows it: it answers the name of a variable, which you pass as secret to browser_fill in the password field of that site, the confirmation too, now and each time you sign in. Called again for an account you already hold, it gives its variable back. Only for an account the user wants you to have, with the email they want on it; never for a password they already have, which they add to the Vault themselves.'
const DISCARD_DESCRIPTION = 'Remove from the Vault a login you just saved with login_create, when the sign-up did not go through or the site asks for another kind of password. Only within a day, and only while nobody else uses it.'

const howToUse = ({ config: { login } }: VaultLoginItem): string =>
    `Its password is in ${login.passwordVar}: type it with browser_fill, secret: "${login.passwordVar}", in the password fields of ${login.site}. Nobody sees it, you included: never click a button that shows it.`

const SAME_PASSWORD = ' Its password has not changed: length and symbols only shape a new one. If the site refused it at sign-up, call login_discard, then login_create again with these limits.'

// One lock for the whole Vault: two coworkers signing up on one site at once must not take the same name.
const LOGINS_LOCK = 'logins'

const auditTarget = ({ config: { name, label, login } }: VaultLoginItem): string => `${name} (${label ?? login.site})`

export function loginTools(ctx: RunContext): ToolSet {
    const { id } = ctx.agent
    return {
        login_create: tool({
            description: CREATE_DESCRIPTION,
            inputSchema: z.object({
                name: z.string().trim().min(1).max(VAULT_ENTRY_NAME_MAX).describe('The site or the service, as people call it'),
                url: publicHttpUrl.describe('The page that asks for the password, in https'),
                email: z.string().trim().min(1).max(200).describe('The email of the account, or the username it signs in with'),
                length: z.number().int().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max).optional().describe(`Only when the site sets a limit; ${PASSWORD_LENGTH.default} characters otherwise`),
                symbols: z.boolean().optional().describe('false only when the site refuses symbols'),
            }),
            execute: async ({ name, url, email, length, symbols }) => {
                const site = siteOfLogin(url)
                if (!site) return `${url} is not the https page of a site, so no login can be tied to it. Nothing was saved.`
                return withKeyedLock(LOGINS_LOCK, async () => {
                    const held = attachedLogins(ctx.agent).find(({ config }) => config.login.site === site && sameEmail(config.label, email))
                    if (held) return `You already have this account: "${held.config.name}", ${held.config.label} on ${site}. ${howToUse(held)}${length !== undefined || symbols !== undefined ? SAME_PASSWORD : ''}`
                    // Unique in the Vault, not only here: an entry whose variable another coworker already has could not be lent to it.
                    const taken = new Set([...Object.keys(agentVariables(ctx.agent)), ...listVaultItemsSync().flatMap(item => Object.keys(item.env))])
                    const passwordVar = loginVariable(site, taken)
                    const created = (await createVaultItem({ kind: 'secret', name, label: email, login: { site, passwordVar }, env: { [passwordVar]: newPassword({ length, symbols }) }, agentIds: [id] })) as VaultLoginItem
                    await auditByCoworker(ctx, 'vaultAppAdded', auditTarget(created))
                    return `Saved in the Vault: "${name}", ${email} on ${site}. ${howToUse(created)} If the sign-up does not go through, call login_discard.`
                })
            },
        }),
        login_discard: tool({
            description: DISCARD_DESCRIPTION,
            inputSchema: z.object({ variable: z.string().describe('The variable login_create gave') }),
            execute: async ({ variable }) =>
                withKeyedLock(LOGINS_LOCK, async () => {
                    const login = loginNamed(ctx.agent, variableName(variable))
                    if (!login) return `You hold no login under ${variable}. Nothing was removed.`
                    const { agentIds, sharedWithAll, createdAt, name } = login.config
                    if (sharedWithAll || agentIds.some(other => other !== id)) return `"${name}" is used by other coworkers: only a person removes it, in the Vault. Nothing was removed.`
                    if (Date.now() - Date.parse(createdAt) > DISCARD_WITHIN_MS) return `"${name}" was saved more than a day ago: only a person removes it, in the Vault. Nothing was removed.`
                    await deleteVaultItem(login.id)
                    await auditByCoworker(ctx, 'vaultAppRemoved', auditTarget(login))
                    return `"${name}" was removed from the Vault.`
                }),
        }),
    }
}
