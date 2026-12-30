import type { Brand } from "@rerun/contracts";
import { AlertMessage } from "../components/AlertMessage";
import type { HeroScene } from "../assets";
import { emailTranslator, type EmailLocale } from "../i18n";

export type OrganizationBillingKind = "welcome" | "trialStarted" | "trialEnding" | "paymentFailed" | "suspended" | "deletion" | "appsPack" | "topUpBought" | "topUpRefused" | "topUpLimit";

export interface OrganizationBillingProps {
  kind: OrganizationBillingKind;
  organizationName: string;
  /** How many client workspaces it pays for (the welcome, the auto top-up), or will pay for at the end of its trial. */
  workspaces?: number;
  /** How many of them the auto top-up just bought. */
  addedWorkspaces?: number;
  /** "$150.00", preformatted: a declined payment, what the auto top-up just charged, or what the end of the trial charges every month. */
  amountLabel?: string;
  /** "$360.00", preformatted: the new monthly price, taxes excluded, after an auto top-up. */
  monthlyLabel?: string;
  /** "19 December 2026", preformatted: when the free trial ends and the card is first charged. */
  trialEndLabel?: string;
  /** How many days the free trial lasts. */
  trialDays?: number;
  /** "28 February 2027", preformatted: when everything is deleted, for a suspension and its notice. */
  deletionLabel?: string;
  /** The console, Stripe's page of the open invoice for a declined payment, or the guide of the apps pack. */
  actionUrl: string;
  appUrl: string;
  locale?: EmailLocale;
  brand?: Brand;
}

const SCENES: Record<OrganizationBillingKind, HeroScene> = {
  welcome: "trial-started",
  trialStarted: "trial-started",
  trialEnding: "trial-ending",
  paymentFailed: "trial-ended",
  suspended: "subscription-ending",
  deletion: "trial-ended",
  appsPack: "trial-started",
  topUpBought: "trial-started",
  topUpRefused: "trial-ended",
  topUpLimit: "trial-ending",
};

/** To the owners of an organization (an agency reselling Rerun), about what it pays Rerun. */
export default function OrganizationBilling({ kind, organizationName, workspaces = 0, addedWorkspaces = 0, amountLabel = "", monthlyLabel = "", trialEndLabel = "", trialDays = 0, deletionLabel = "", actionUrl, appUrl, locale, brand }: OrganizationBillingProps) {
  const t = emailTranslator(locale, brand?.name);
  const body = {
    welcome: () => t("organizationBilling.welcome.body", { organization: organizationName, count: workspaces }),
    trialStarted: () => t("organizationBilling.trialStarted.body", { organization: organizationName, days: trialDays, count: workspaces, amount: amountLabel, date: trialEndLabel }),
    trialEnding: () => t("organizationBilling.trialEnding.body", { organization: organizationName, count: workspaces, amount: amountLabel, date: trialEndLabel }),
    paymentFailed: () => (amountLabel ? t("organizationBilling.paymentFailed.bodyWithAmount", { organization: organizationName, amount: amountLabel }) : t("organizationBilling.paymentFailed.body", { organization: organizationName })),
    suspended: () => t("organizationBilling.suspended.body", { organization: organizationName, date: deletionLabel }),
    deletion: () => t("organizationBilling.deletion.body", { organization: organizationName, date: deletionLabel }),
    appsPack: () => t("organizationBilling.appsPack.body", { organization: organizationName }),
    topUpBought: () => {
      const bought = { organization: organizationName, added: addedWorkspaces, count: workspaces, amount: amountLabel };
      return monthlyLabel ? t("organizationBilling.topUpBought.bodyWithMonthly", { ...bought, monthly: monthlyLabel }) : t("organizationBilling.topUpBought.body", bought);
    },
    topUpRefused: () => t("organizationBilling.topUpRefused.body", { organization: organizationName }),
    topUpLimit: () => t("organizationBilling.topUpLimit.body", { organization: organizationName, count: workspaces }),
  }[kind]();
  return (
    <AlertMessage
      hero={{ scene: SCENES[kind] }}
      heading={t(`organizationBilling.${kind}.heading`, { organization: organizationName, date: deletionLabel })}
      body={body}
      action={{ label: t(`organizationBilling.${kind}.button`), href: actionUrl }}
      appUrl={appUrl}
      locale={locale}
      brand={brand}
    />
  );
}

export function organizationBillingSubject(kind: OrganizationBillingKind, organizationName: string, locale?: EmailLocale, deletionLabel = ""): string {
  const key = `organizationBilling${kind[0]!.toUpperCase()}${kind.slice(1)}` as `organizationBilling${Capitalize<OrganizationBillingKind>}`;
  return emailTranslator(locale)(`subjects.${key}`, { organization: organizationName, date: deletionLabel });
}

OrganizationBilling.PreviewProps = {
  kind: "welcome",
  organizationName: "Nordlys",
  workspaces: 10,
  actionUrl: "https://app.rerun.build/organization",
  appUrl: "https://app.rerun.build",
} satisfies OrganizationBillingProps;
