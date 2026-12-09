import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface PartnerOfferProps {
  partner: string;
  months: number;
  claimUrl: string;
  appUrl: string;
  locale?: EmailLocale;
}

// Sent once a partner's offer is paid: the buyer may have closed the tab before signing in, and this
// link is then the only way to put the plan they paid for on a workspace.
export default function PartnerOffer({ partner, months, claimUrl, appUrl, locale }: PartnerOfferProps) {
  const t = emailTranslator(locale);
  return (
    <Layout preview={t("partnerOffer.preview", { partner })} appUrl={appUrl} locale={locale}>
      <Heading style={text.heading}>{t("partnerOffer.heading")}</Heading>
      <Text style={text.paragraph}>{t("partnerOffer.body", { partner, months })}</Text>
      <Section style={cta}>
        <Button href={claimUrl}>{t("partnerOffer.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("partnerOffer.footnote")}</Text>
    </Layout>
  );
}

PartnerOffer.PreviewProps = {
  partner: "JoinSecret",
  months: 3,
  claimUrl: "https://app.rerun.build/offer/claim?session_id=cs_live_a1B2c3",
  appUrl: "https://app.rerun.build",
} satisfies PartnerOfferProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
