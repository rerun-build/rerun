import type { VaultAccount } from '@rerun/contracts'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { FromVault } from '@/components/vault/FromVault'
import type { VaultLending } from '@/data/useVaultAccounts'

const ACCOUNTS: VaultAccount[] = ['clement-rerun', 'acme-bot', 'ops'].map((label, i) => ({ id: `item-${i}`, slug: 'github', label }))

function vaultOf(accounts: VaultAccount[], overrides: Partial<VaultLending> = {}): VaultLending {
    return {
        accounts,
        accountsFor: slug => accounts.filter(account => account.slug === slug),
        canAttach: true,
        lending: null,
        errorFor: () => null,
        lend: jest.fn(async () => true),
        reload: () => {},
        ...overrides,
    }
}

const radios = () => screen.queryAllByRole('radio')
const useButtons = () => screen.getAllByRole('button').filter(button => String(button.props.accessibilityLabel).startsWith('Use '))

describe('FromVault', () => {
    it('lists the accounts as one choice, the first picked, under a single Use button', async () => {
        await render(<FromVault slug="github" vault={vaultOf(ACCOUNTS)} onLent={() => {}} />)

        expect(radios().map(radio => radio.props.accessibilityState.checked)).toEqual([true, false, false])
        expect(useButtons().map(button => button.props.accessibilityLabel)).toEqual(['Use clement-rerun'])
    })

    it('lends the account picked, then says so', async () => {
        const vault = vaultOf(ACCOUNTS)
        const onLent = jest.fn()
        await render(<FromVault slug="github" vault={vault} onLent={onLent} />)

        await fireEvent.press(radios()[1])
        expect(useButtons().map(button => button.props.accessibilityLabel)).toEqual(['Use acme-bot'])
        await fireEvent.press(useButtons()[0])

        expect(vault.lend).toHaveBeenCalledWith(ACCOUNTS[1])
        await waitFor(() => expect(onLent).toHaveBeenCalledWith(ACCOUNTS[1]))
    })

    it('shows a lone account as a plain row, without a choice to make', async () => {
        await render(<FromVault slug="github" vault={vaultOf(ACCOUNTS.slice(0, 1))} onLent={() => {}} />)

        expect(radios()).toHaveLength(0)
        expect(screen.getByText('clement-rerun')).toBeTruthy()
        expect(useButtons()).toHaveLength(1)
    })

    it('writes why the user cannot lend an account, and turns the choice off', async () => {
        await render(<FromVault slug="github" vault={vaultOf(ACCOUNTS, { canAttach: false })} onLent={() => {}} />)

        expect(useButtons()[0].props.accessibilityState.disabled).toBe(true)
        expect(radios().every(radio => radio.props.accessibilityState.disabled)).toBe(true)
        expect(screen.getByText("You don't manage this coworker's Box")).toBeTruthy()
    })

    it('spins on the account being lent and holds the rest of the choice meanwhile', async () => {
        await render(<FromVault slug="github" vault={vaultOf(ACCOUNTS, { lending: 'item-0' })} onLent={() => {}} />)

        expect(useButtons()[0].props.accessibilityState.busy).toBe(true)
        expect(radios().every(radio => radio.props.accessibilityState.disabled)).toBe(true)
    })

    it('shows nothing once the Vault has no account of the app left', async () => {
        await render(<FromVault slug="notion" vault={vaultOf(ACCOUNTS)} onLent={() => {}} />)

        expect(screen.queryByText('Already in the Vault')).toBeNull()
    })
})
