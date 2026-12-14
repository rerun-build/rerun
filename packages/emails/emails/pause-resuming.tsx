import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { MetaTable } from "../components/MetaTable";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface PauseResumingProps {
  workspaceName: string | null;
  /** "29 October", preformatted: the day the pause ends and billing starts again. */
  backLabel: string;
  daysLeft: number;
  /** "$29.00", preformatted. Left out when Stripe could not quote the invoice. */
  amountLabel?: string;
  billingUrl: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * Three days before the end of the pause a paying customer chose instead of cancelling: the
 * workspace comes back on its own that day, and the plan is billed again from then.
 */
export default function PauseResuming({ workspaceName, backLabel, daysLeft, amountLabel, billingUrl, boardUrl, appUrl, unsubscribeUrl, locale, brand }: PauseResumingProps) {
  const t = emailTranslator(locale, brand?.name);
  const workspace = workspaceName ?? t("common.yourWorkspace");

  return (
    <Layout preview={t("pauseResuming.preview", { date: backLabel })} hero={{ scene: "trial-ending", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t("pauseResuming.heading", { daysLeft })}</Heading>
      <Text style={text.paragraph}>{t.rich("pauseResuming.body", { workspace, date: backLabel, strong })}</Text>

      <Section style={meta}>
        <MetaTable
          locale={locale}
          rows={[
            { label: t("common.meta.workspace"), value: workspace },
            { label: t("common.meta.backOn"), value: backLabel },
            ...(amountLabel ? [{ label: t("common.meta.amount"), value: amountLabel }] : []),
          ]}
        />
      </Section>

      <Section style={cta}>
        <Button brand={brand} href={billingUrl}>{t("pauseResuming.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("pauseResuming.footnote", { date: backLabel })}</Text>
    </Layout>
  );
}

PauseResuming.PreviewProps = {
  workspaceName: "Acme",
  backLabel: "29 October",
  daysLeft: 3,
  amountLabel: "$29.00",
  billingUrl: "https://app.rerun.build/?billing=1",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies PauseResumingProps;

const meta: React.CSSProperties = {
  margin: "0 0 4px",
};

const cta: React.CSSProperties = {
  margin: "24px 0",
};
