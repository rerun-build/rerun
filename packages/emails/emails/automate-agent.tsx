import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface AutomateAgentProps {
  agentName: string;
  /** The coworker's routines, where a task that runs on its own is set. */
  scheduleUrl: string;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/** The fourth day of a trial whose coworkers only work when asked: a task that runs on its own. */
export default function AutomateAgent({ agentName, scheduleUrl, boardUrl, appUrl, unsubscribeUrl, locale, brand }: AutomateAgentProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("automateAgent.preview", { agentName })} hero={{ scene: "automate-agent", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t("automateAgent.heading", { agentName })}</Heading>
      <Text style={text.paragraph}>{t.rich("automateAgent.body", { agentName, strong })}</Text>
      <Text style={text.paragraph}>{t("automateAgent.examples")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={scheduleUrl}>{t("automateAgent.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("automateAgent.footnote")}</Text>
    </Layout>
  );
}

AutomateAgent.PreviewProps = {
  agentName: "Atlas",
  scheduleUrl: "https://app.rerun.build/?agent=1&tab=scheduled",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies AutomateAgentProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
