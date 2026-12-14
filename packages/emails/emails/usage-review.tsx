import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { MetaTable } from "../components/MetaTable";
import { ReferralBlock } from "../components/ReferralBlock";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

/** The one thing the review puts forward. `price` is preformatted ("$10.00"), per month or per year. */
export type UsageHighlight =
  | { kind: "storage"; percent: number; gb: number; price: string; perYear: boolean }
  | { kind: "linkedin" | "whatsapp"; price: string; perYear: boolean };

export interface UsageReviewProps {
  firstName: string | null;
  /** How many months the plan has run: 3, 6, 9 or 12. */
  months: number;
  /** Successful runs of the last 90 days. Left out when unknown. */
  runs?: number;
  /** Coworkers of the workspace. Left out when there are none. */
  coworkers?: number;
  highlight?: UsageHighlight;
  /** Where the highlight is bought, or the app when there is none. */
  actionUrl: string;
  /** The person's referral link, for a plan that earns free months. */
  referral?: { link: string; cap: number };
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * Every three months of a plan: what the coworkers did, the one thing worth adding given how the
 * workspace is used, and the referral link. A figure that is not known is left out, never guessed.
 */
export default function UsageReview({ firstName, months, runs, coworkers, highlight, actionUrl, referral, boardUrl, appUrl, unsubscribeUrl, locale, brand }: UsageReviewProps) {
  const t = emailTranslator(locale, brand?.name);
  const rows = [
    ...(coworkers !== undefined ? [{ label: t("common.meta.coworkers"), value: t("usageReview.coworkers", { count: coworkers }) }] : []),
    ...(runs !== undefined ? [{ label: t("common.meta.runsLast90Days"), value: t("usageReview.runs", { count: runs }) }] : []),
  ];

  return (
    <Layout preview={t("usageReview.preview", { months })} hero={{ scene: "automate-agent", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t("usageReview.headingNamed", { firstName, months }) : t("usageReview.heading", { months })}</Heading>
      {rows.length > 0 && (
        <>
          <Text style={text.paragraph}>{t("usageReview.body")}</Text>
          <Section style={meta}>
            <MetaTable locale={locale} rows={rows} />
          </Section>
        </>
      )}
      {highlight && <Text style={text.paragraph}>{highlightLine(t, highlight)}</Text>}
      <Section style={cta}>
        <Button brand={brand} href={actionUrl}>{highlight ? t(`usageReview.button.${highlight.kind}`) : t("usageReview.button.open")}</Button>
      </Section>
      {referral && (
        <>
          <Text style={text.paragraph}>{t("usageReview.referralIntro")}</Text>
          <ReferralBlock link={referral.link} cap={referral.cap} t={t} />
        </>
      )}
    </Layout>
  );
}

function highlightLine(t: ReturnType<typeof emailTranslator>, highlight: UsageHighlight): string {
  const period = highlight.perYear ? "year" : "month";
  if (highlight.kind === "storage") return t("usageReview.highlight.storage", { percent: highlight.percent, gb: highlight.gb, price: highlight.price, period });
  return t(`usageReview.highlight.${highlight.kind}`, { price: highlight.price, period });
}

UsageReview.PreviewProps = {
  firstName: "Ada",
  months: 3,
  runs: 412,
  coworkers: 4,
  highlight: { kind: "linkedin", price: "$9.00", perYear: false },
  actionUrl: "https://app.rerun.build/?app=linkedin",
  referral: { link: "https://app.rerun.build/i/ada", cap: 12 },
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies UsageReviewProps;

const meta: React.CSSProperties = {
  margin: "0 0 16px",
};

const cta: React.CSSProperties = {
  margin: "24px 0",
};
