import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface TrustpilotInviteProps {
  firstName: string | null;
  /** Rerun's page on Trustpilot where a review is written. */
  reviewUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * A review on Trustpilot, asked of every customer at the same moment of their plan, whatever they
 * think of it: no reward, and nothing that steers the review either way.
 */
export default function TrustpilotInvite({ firstName, reviewUrl, appUrl, unsubscribeUrl, locale, brand }: TrustpilotInviteProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("trustpilotInvite.preview")} hero={{ scene: "trial-started" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t("trustpilotInvite.headingNamed", { firstName }) : t("trustpilotInvite.heading")}</Heading>
      <Text style={text.paragraph}>{t("trustpilotInvite.body")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={reviewUrl}>{t("trustpilotInvite.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("trustpilotInvite.footnote")}</Text>
    </Layout>
  );
}

TrustpilotInvite.PreviewProps = {
  firstName: "Ada",
  reviewUrl: "https://www.trustpilot.com/evaluate/rerun.build",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies TrustpilotInviteProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
