import { attachedLogins } from '../../../vault/logins.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const MAX_LISTED = 40

// A new conversation knows nothing of the account an earlier one made: without this list the coworker
// signs up again or asks for the password. Names only, never a value.
export const loginsSection: PromptSection = ({ agent, tools, takeover }) => {
    if (!tools.logins || !takeover) return ''
    const logins = attachedLogins(agent)
    if (logins.length === 0) return ''
    const lines = logins.slice(-MAX_LISTED).map(({ config: { name, label, login } }) => `- ${name}: ${label ?? 'no email kept'} on ${login.site}, password in ${login.passwordVar}`)
    const older = logins.length - lines.length
    return section(
        'logins',
        `You already have an account on these sites. To sign in, open the sign-in page of the site on your screen and use browser_fill: the email in its field, and the variable as secret in the password field. The password is typed unseen and only on that site; it is not in your shell. Never click a button that shows it, and never ask the user for it nor go through "forgot password" before you tried it.\n${lines.join('\n')}${older > 0 ? `\n- ${older} older: login_create with the same site and email gives back the variable.` : ''}`,
    )
}
