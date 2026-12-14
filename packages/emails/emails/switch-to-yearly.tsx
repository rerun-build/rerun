import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface SwitchToYearlyProps {
  firstName: string | null;
  /** How much less the yearly plan costs than twelve months, a whole percent. */
  percent: number;
  /** The days of the last 30 the person had the app open. */
  activeDays: number;
  /** The plans of the workspace's Billing. */
  billingUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * A monthly subscriber who comes back most days, a month into paying: the same plan billed by the
 * year costs less. One button, to the plans.
 */
export default function SwitchToYearly({ firstName, percent, activeDays, billingUrl, appUrl, unsubscribeUrl, locale, brand }: SwitchToYearlyProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("switchToYearly.preview", { percent })} hero={{ scene: "trial-started" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t("switchToYearly.headingNamed", { firstName, percent }) : t("switchToYearly.heading", { percent })}</Heading>
      <Text style={text.paragraph}>{t.rich("switchToYearly.body", { days: activeDays, percent, strong })}</Text>
      <Section style={cta}>
        <Button brand={brand} href={billingUrl}>{t("switchToYearly.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("switchToYearly.footnote")}</Text>
    </Layout>
  );
}

SwitchToYearly.PreviewProps = {
  firstName: "Ada",
  percent: 20,
  activeDays: 21,
  billingUrl: "https://app.rerun.build/?billing=1",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies SwitchToYearlyProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
