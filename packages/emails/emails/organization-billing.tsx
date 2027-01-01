import { TRIAL_DAYS, type Brand } from "@rerun/contracts";
import { AlertMessage } from "../components/AlertMessage";
import type { HeroScene } from "../assets";
import { emailTranslator, type EmailLocale } from "../i18n";

export type OrganizationBillingKind = "welcome" | "trialStarted" | "trialEnding" | "firstPaymentFailed" | "paymentFailed" | "suspended" | "deletion" | "appsPack" | "topUpBought" | "topUpRefused" | "topUpLimit";

export interface OrganizationBillingProps {
  kind: OrganizationBillingKind;
  organizationName: string;
  /** The first client, whose activation started the trial. */
  clientName?: string;
  /** How many client workspaces it pays for (the auto top-up), or will pay for at the end of its trial. */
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
  firstPaymentFailed: "trial-ended",
  paymentFailed: "trial-ended",
  suspended: "subscription-ending",
  deletion: "trial-ended",
  appsPack: "trial-started",
  topUpBought: "trial-started",
  topUpRefused: "trial-ended",
  topUpLimit: "trial-ending",
};

/** To the owners of an organization (an agency reselling Rerun), about what it pays Rerun. */
export default function OrganizationBilling({ kind, organizationName, clientName, workspaces = 0, addedWorkspaces = 0, amountLabel = "", monthlyLabel = "", trialEndLabel = "", trialDays = 0, deletionLabel = "", actionUrl, appUrl, locale, brand }: OrganizationBillingProps) {
  const t = emailTranslator(locale, brand?.name);
  const body = {
    welcome: () => t("organizationBilling.welcome.body", { days: trialDays }),
    trialStarted: () => {
      const terms = { days: trialDays, count: workspaces, amount: amountLabel, date: trialEndLabel };
      return clientName ? t("organizationBilling.trialStarted.bodyClient", { ...terms, client: clientName }) : t("organizationBilling.trialStarted.body", { ...terms, organization: organizationName });
    },
    trialEnding: () => t("organizationBilling.trialEnding.body", { organization: organizationName, count: workspaces, amount: amountLabel, date: trialEndLabel }),
    firstPaymentFailed: () => t("organizationBilling.firstPaymentFailed.body", { organization: organizationName, amount: amountLabel }),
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
  const startedClient = kind === "trialStarted" ? clientName : undefined;
  return (
    <AlertMessage
      hero={{ scene: SCENES[kind] }}
      heading={startedClient ? t("organizationBilling.trialStarted.headingClient", { client: startedClient }) : t(`organizationBilling.${kind}.heading`, { organization: organizationName, date: deletionLabel })}
      body={body}
      action={{ label: startedClient ? t("organizationBilling.trialStarted.buttonClient") : t(`organizationBilling.${kind}.button`), href: actionUrl }}
      appUrl={appUrl}
      locale={locale}
      brand={brand}
    />
  );
}

export function organizationBillingSubject({ kind, organizationName, clientName, trialDays = 0, deletionLabel = "", locale }: Pick<OrganizationBillingProps, "kind" | "organizationName" | "clientName" | "trialDays" | "deletionLabel" | "locale">): string {
  if (kind === "trialStarted" && clientName) return emailTranslator(locale)("subjects.organizationBillingTrialStartedClient", { client: clientName, days: trialDays });
  const key = `organizationBilling${kind[0]!.toUpperCase()}${kind.slice(1)}` as `organizationBilling${Capitalize<OrganizationBillingKind>}`;
  return emailTranslator(locale)(`subjects.${key}`, { organization: organizationName, date: deletionLabel });
}

OrganizationBilling.PreviewProps = {
  kind: "welcome",
  organizationName: "Nordlys",
  trialDays: TRIAL_DAYS,
  actionUrl: "https://app.rerun.build/organization",
  appUrl: "https://app.rerun.build",
} satisfies OrganizationBillingProps;
