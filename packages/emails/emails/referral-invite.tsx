import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { ReferralBlock } from "../components/ReferralBlock";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface ReferralInviteProps {
  firstName: string | null;
  /** The person's own `/i/<code>` link. */
  link: string;
  /** How many free months referring can earn at most. */
  cap: number;
  /** Refer a friend, in the workspace's Billing: the friends who joined and the months earned. */
  referralsUrl: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/** Three weeks into paying, to a subscriber who keeps coming back: their link to refer a friend. */
export default function ReferralInvite({ firstName, link, cap, referralsUrl, appUrl, unsubscribeUrl, locale, brand }: ReferralInviteProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("referralInvite.preview")} hero={{ scene: "team-invite" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t("referralInvite.headingNamed", { firstName }) : t("referralInvite.heading")}</Heading>
      <Text style={text.paragraph}>{t("referralInvite.body")}</Text>
      <ReferralBlock link={link} cap={cap} t={t} />
      <Section style={cta}>
        <Button brand={brand} href={referralsUrl}>{t("referralInvite.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("referralInvite.footnote")}</Text>
    </Layout>
  );
}

ReferralInvite.PreviewProps = {
  firstName: "Ada",
  link: "https://app.rerun.build/i/ada",
  cap: 12,
  referralsUrl: "https://app.rerun.build/?billing=referrals",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies ReferralInviteProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
