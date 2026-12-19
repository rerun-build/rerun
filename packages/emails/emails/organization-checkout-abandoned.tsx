import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { TRIAL_DAYS, type Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface OrganizationCheckoutAbandonedProps {
  /** `reminder` an hour after the payment was left, `lastCall` a day after it. */
  variant: "reminder" | "lastCall";
  organizationName: string;
  /** How many client workspaces the agency chose on the form. */
  workspaces: number;
  /** The form of the white label, filled in with the name and the workspaces. */
  actionUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * An agency that filled in the form of its organization, opened the payment and left. Both emails
 * bring it back to the form as it left it, on the free trial.
 */
export default function OrganizationCheckoutAbandoned({ variant, organizationName, workspaces, actionUrl, appUrl, unsubscribeUrl, locale, brand }: OrganizationCheckoutAbandonedProps) {
  const t = emailTranslator(locale, brand?.name);
  const values = { organization: organizationName, count: workspaces, days: TRIAL_DAYS };
  return (
    <Layout preview={t(`organizationCheckoutAbandoned.${variant}.preview`, values)} hero={{ scene: "trial-started" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t(`organizationCheckoutAbandoned.${variant}.heading`, values)}</Heading>
      <Text style={text.paragraph}>{t(`organizationCheckoutAbandoned.${variant}.body`, values)}</Text>
      <Section style={cta}>
        <Button brand={brand} href={actionUrl}>{t(`organizationCheckoutAbandoned.${variant}.button`, values)}</Button>
      </Section>
      <Text style={text.footnote}>{t(`organizationCheckoutAbandoned.${variant}.footnote`, values)}</Text>
    </Layout>
  );
}

OrganizationCheckoutAbandoned.PreviewProps = {
  variant: "reminder",
  organizationName: "Studio Nova",
  workspaces: 10,
  actionUrl: "https://app.rerun.build/organization/start?name=Studio+Nova&workspaces=10",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies OrganizationCheckoutAbandonedProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
