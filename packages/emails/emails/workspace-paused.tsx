import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { MetaTable } from "../components/MetaTable";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface WorkspacePausedProps {
  workspaceName: string | null;
  /** When the workspace was paused, "12 March". Preformatted. */
  pausedLabel: string;
  /** Until when its saved copy is kept, "10 June". Preformatted. */
  keptUntilLabel: string;
  billingUrl: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * Sent when a workspace whose payment was declined is paused. The decline itself had its own email:
 * this one says the pause happened, that nothing is lost, and that another card brings it back.
 */
export default function WorkspacePaused({
  workspaceName,
  pausedLabel,
  keptUntilLabel,
  billingUrl,
  boardUrl,
  appUrl,
  unsubscribeUrl,
  locale,
  brand,
}: WorkspacePausedProps) {
  const t = emailTranslator(locale, brand?.name);
  const workspace = workspaceName ?? t("common.yourWorkspace");

  return (
    <Layout
      preview={t("workspacePaused.preview", { keptUntil: keptUntilLabel })}
      hero={{ scene: "trial-ended", board: boardUrl }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    >
      <Heading style={text.heading}>{t("workspacePaused.heading")}</Heading>
      <Text style={text.paragraph}>{t.rich("workspacePaused.body", { workspace, keptUntil: keptUntilLabel, strong })}</Text>

      <Section style={meta}>
        <MetaTable
          locale={locale}
          rows={[
            { label: t("common.meta.workspace"), value: workspace },
            { label: t("common.meta.pausedSince"), value: pausedLabel },
          ]}
        />
      </Section>

      <Section style={cta}>
        <Button brand={brand} href={billingUrl}>{t("workspacePaused.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("workspacePaused.footnote")}</Text>
    </Layout>
  );
}

WorkspacePaused.PreviewProps = {
  workspaceName: "Acme",
  pausedLabel: "12 March",
  keptUntilLabel: "10 June",
  billingUrl: "https://app.rerun.build/?billing=1",
  appUrl: "https://app.rerun.build",
} satisfies WorkspacePausedProps;

const meta: React.CSSProperties = {
  margin: "0 0 4px",
};

const cta: React.CSSProperties = {
  margin: "24px 0",
};
