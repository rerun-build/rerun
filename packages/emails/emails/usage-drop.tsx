import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface UsageDropProps {
  firstName: string | null;
  /** Successful runs of the last 30 days. Left out when unknown or none. */
  runs?: number;
  /** One template worth launching next, from the same shortlist as the recommendations email. */
  idea?: { title: string; line: string; url: string };
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * A subscriber who comes back much less than before: what the coworkers did this month, then one
 * coworker worth launching. Sent only when it has at least one of the two to say.
 */
export default function UsageDrop({ firstName, runs, idea, appUrl, unsubscribeUrl, locale, brand }: UsageDropProps) {
  const t = emailTranslator(locale, brand?.name);
  const heading = runs !== undefined ? t("usageDrop.headingRuns", { count: runs }) : firstName ? t("usageDrop.headingNamed", { firstName }) : t("usageDrop.heading");
  return (
    <Layout preview={t("usageDrop.preview")} hero={{ scene: "agent-idle" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{heading}</Heading>
      {runs !== undefined && <Text style={text.paragraph}>{t.rich("usageDrop.runs", { count: runs, strong })}</Text>}
      {idea && <Text style={text.paragraph}>{t.rich("usageDrop.idea", { title: idea.title, line: idea.line, strong })}</Text>}
      <Section style={cta}>
        <Button brand={brand} href={idea?.url ?? appUrl}>{idea ? t("usageDrop.button.idea") : t("usageDrop.button.open")}</Button>
      </Section>
    </Layout>
  );
}

UsageDrop.PreviewProps = {
  firstName: "Ada",
  runs: 86,
  idea: { title: "Compile a daily news digest and send it via Gmail", line: "Ranks and summarises your sources every morning and drops the digest in your inbox", url: "https://app.rerun.build/?template=daily-news-digest-gmail" },
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies UsageDropProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
