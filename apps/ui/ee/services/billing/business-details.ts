import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { normalizeTaxIdValue, taxIdTypesFor, type TaxIdStatus, type TaxIdType } from '@/ee/lib/billing/tax-id'
import { stripe } from '@/ee/lib/billing/stripe'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { AppError } from '@/lib/i18n/action-error'
import { selectSingle } from '@/supabase/supabase-helpers'
import type Stripe from 'stripe'

// The name and the tax ID the invoices carry.

export type BusinessTaxId = { type: TaxIdType; value: string; status: TaxIdStatus | null }

// `country` is the billing address's: the tax ID types on offer are read off it, and a customer
// without one (a trial started without a card) has nothing to check a number against yet.
export type BusinessDetails = { name: string | null; country: string | null; taxId: BusinessTaxId | null }

function customerTaxIds(customer: Stripe.Customer): Stripe.TaxId[] {
    return customer.tax_ids?.data ?? []
}

export function businessDetailsOf(customer: Stripe.Customer | null): BusinessDetails {
    if (!customer) return { name: null, country: null, taxId: null }
    const taxId = customerTaxIds(customer).find(id => id.type !== 'unknown')
    return {
        name: customer.name ?? null,
        country: customer.address?.country ?? null,
        taxId: taxId ? { type: taxId.type as TaxIdType, value: taxId.value, status: taxId.verification?.status ?? null } : null,
    }
}

async function requireBillingCustomer(): Promise<Stripe.Customer> {
    const workspaceId = await requireWorkspaceId()
    const { data: workspace } = await selectSingle(createServiceRoleClient(), 'workspaces', ['stripe_customer_id'] as const, { id: workspaceId })
    if (!workspace?.stripe_customer_id) throw new AppError('noBillingAccount')
    const customer = await stripe.customers.retrieve(workspace.stripe_customer_id, { expand: ['tax_ids'] })
    if (customer.deleted) throw new AppError('billingAccountClosed')
    return customer
}

function countryName(country: string): string {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? country
}

function isInvalidTaxIdError(err: unknown): boolean {
    return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'tax_id_invalid'
}

export type BusinessDetailsInput = { name: string; type: TaxIdType; value: string }

// One number per customer: the new one is created before the old ones go, so a number Stripe
// refuses leaves the one already on file in place. Only the invoices finalized from now on carry
// it; the ones already issued are left as they are.
export async function saveBusinessDetails(input: BusinessDetailsInput): Promise<BusinessDetails> {
    const customer = await requireBillingCustomer()
    const country = customer.address?.country
    if (!country) throw new AppError('addCardBeforeTaxId')
    if (!taxIdTypesFor(country).includes(input.type)) throw new AppError('taxIdTypeMismatch', { country: countryName(country) })

    const value = normalizeTaxIdValue(input.type, input.value, country)
    const existing = customerTaxIds(customer)
    let kept = existing.find(id => id.type === input.type && id.value === value)
    if (!kept) {
        try {
            kept = await stripe.customers.createTaxId(customer.id, { type: input.type, value })
        } catch (err) {
            if (isInvalidTaxIdError(err)) throw new AppError('taxIdInvalid', { country: countryName(country) })
            throw err
        }
    }
    const keptId = kept.id
    await Promise.all(existing.filter(id => id.id !== keptId).map(id => stripe.customers.deleteTaxId(customer.id, id.id)))

    const name = input.name.trim()
    if (name !== customer.name) await stripe.customers.update(customer.id, { name })

    return {
        name,
        country,
        taxId: { type: input.type, value: kept.value, status: kept.verification?.status ?? null },
    }
}

export async function removeTaxId(): Promise<void> {
    const customer = await requireBillingCustomer()
    await Promise.all(customerTaxIds(customer).map(id => stripe.customers.deleteTaxId(customer.id, id.id)))
}
