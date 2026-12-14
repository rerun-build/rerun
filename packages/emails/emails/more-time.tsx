import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface MoreTimeProps {
  agentName: string;
  days: number;
  /** The signed link that adds the days, without signing in. */
  claimUrl: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * The last day of a trial its owner kept coming back to: a few more days, taken in one click. Sent
 * only where the WhatsApp message cannot carry the offer.
 */
export default function MoreTime({ agentName, days, claimUrl, boardUrl, appUrl, unsubscribeUrl, locale, brand }: MoreTimeProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("moreTime.preview", { count: days })} hero={{ scene: "trial-ending", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t("moreTime.heading")}</Heading>
      <Text style={text.paragraph}>{t.rich("moreTime.body", { agentName, count: days, strong })}</Text>
      <Section style={cta}>
        <Button brand={brand} href={claimUrl}>{t("moreTime.button", { count: days })}</Button>
      </Section>
      <Text style={text.footnote}>{t("moreTime.footnote")}</Text>
    </Layout>
  );
}

MoreTime.PreviewProps = {
  agentName: "Atlas",
  days: 3,
  claimUrl: "https://app.rerun.build/go/token",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies MoreTimeProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
