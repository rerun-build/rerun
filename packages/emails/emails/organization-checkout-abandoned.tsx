import { TRIAL_DAYS, type Brand } from "@rerun/contracts";
import { AlertMessage } from "../components/AlertMessage";
import { emailTranslator, type EmailLocale } from "../i18n";

export interface OrganizationCheckoutAbandonedProps {
  /** `reminder` an hour after the trial was left waiting, `lastCall` a day after it. */
  variant: "reminder" | "lastCall";
  organizationName: string;
  /** The client filled in before the card, null when none was. */
  clientName: string | null;
  /** The new client's page of the console, as it was left. */
  actionUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/** To an agency whose console is open and whose free trial has not started: it starts with its first client. */
export default function OrganizationCheckoutAbandoned({ variant, organizationName, clientName, actionUrl, appUrl, unsubscribeUrl, locale, brand }: OrganizationCheckoutAbandonedProps) {
  const t = emailTranslator(locale, brand?.name);
  const values = { organization: organizationName, client: clientName ?? "", days: TRIAL_DAYS };
  const known = clientName ? "" : "NoClient";
  return (
    <AlertMessage
      hero={{ scene: "trial-ending" }}
      heading={t(`organizationCheckoutAbandoned.${variant}.heading${known}`, values)}
      body={t(`organizationCheckoutAbandoned.${variant}.body${known}`, values)}
      action={{ label: t(`organizationCheckoutAbandoned.${variant}.button${known}`), href: actionUrl }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    />
  );
}

export function organizationCheckoutAbandonedSubject(variant: OrganizationCheckoutAbandonedProps["variant"], organizationName: string, clientName: string | null, locale?: EmailLocale): string {
  const key = variant === "reminder" ? "organizationCheckoutReminder" : "organizationCheckoutLastCall";
  return emailTranslator(locale)(`subjects.${key}${clientName ? "" : "NoClient"}`, { organization: organizationName, client: clientName ?? "", days: TRIAL_DAYS });
}

OrganizationCheckoutAbandoned.PreviewProps = {
  variant: "reminder",
  organizationName: "Studio Nova",
  clientName: "Globex",
  actionUrl: "https://app.rerun.build/organization/workspaces/new",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies OrganizationCheckoutAbandonedProps;
