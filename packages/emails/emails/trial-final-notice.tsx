import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { MetaTable } from "../components/MetaTable";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

/** Two hours before the end of a trial with no card on file: what stops, and what is kept. */
export interface TrialFinalNoticeProps {
  workspaceName: string | null;
  /** "12 March, 14:00 UTC", preformatted. */
  trialEndsLabel: string;
  /** When an unpaid workspace is paused, same format. */
  pausedLabel: string;
  /** Until when the paused workspace is saved, "11 June". Preformatted. */
  keptUntilLabel: string;
  billingUrl: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

export default function TrialFinalNotice({
  workspaceName,
  trialEndsLabel,
  pausedLabel,
  keptUntilLabel,
  billingUrl,
  boardUrl,
  appUrl,
  unsubscribeUrl,
  locale,
  brand,
}: TrialFinalNoticeProps) {
  const t = emailTranslator(locale, brand?.name);
  const workspace = workspaceName ?? t("common.yourWorkspace");

  return (
    <Layout
      preview={t("trialFinalNotice.previewNoCard", { date: trialEndsLabel })}
      hero={{ scene: "trial-ending", board: boardUrl }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    >
      <Heading style={text.heading}>{t("trialFinalNotice.heading")}</Heading>
      <Text style={text.paragraph}>
        {t.rich("trialFinalNotice.noCard", { workspace, date: trialEndsLabel, strong })}
      </Text>
      <Text style={text.paragraph}>
        {t.rich("trialFinalNotice.noCardPause", { pausedAt: pausedLabel, keptUntil: keptUntilLabel, strong })}
      </Text>

      <Section style={meta}>
        <MetaTable
          locale={locale}
          rows={[
            { label: t("common.meta.workspace"), value: workspace },
            { label: t("common.meta.trialEnds"), value: trialEndsLabel },
            { label: t("common.meta.workspacePaused"), value: pausedLabel },
          ]}
        />
      </Section>

      <Section style={cta}>
        <Button brand={brand} href={billingUrl}>
          {t("trialFinalNotice.buttonNoCard")}
        </Button>
      </Section>
    </Layout>
  );
}

TrialFinalNotice.PreviewProps = {
  workspaceName: "Acme",
  trialEndsLabel: "12 March, 14:00 UTC",
  pausedLabel: "12 March, 16:00 UTC",
  keptUntilLabel: "10 June",
  billingUrl: "https://app.rerun.build/?billing=1",
  appUrl: "https://app.rerun.build",
} satisfies TrialFinalNoticeProps;

const meta: React.CSSProperties = {
  margin: "0 0 4px",
};

const cta: React.CSSProperties = {
  margin: "24px 0",
};
