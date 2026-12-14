import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface ConnectAiProps {
  agentName: string;
  /** The AI providers settings of the workspace. */
  connectUrl: string;
  /** Whether plugging the AI in still adds a trial day. */
  dayOnUs: boolean;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/**
 * A trial with no AI of its own a few hours in: its coworkers run on the credits the account came
 * with and stop when they run out. One action, one button.
 */
export default function ConnectAi({ agentName, connectUrl, dayOnUs, boardUrl, appUrl, unsubscribeUrl, locale, brand }: ConnectAiProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("connectAi.preview")} hero={{ scene: "agent-idle", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{t("connectAi.heading")}</Heading>
      <Text style={text.paragraph}>{t.rich("connectAi.body", { agentName, strong })}</Text>
      <Text style={text.paragraph}>{t("connectAi.how")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={connectUrl}>{t("connectAi.button")}</Button>
      </Section>
      {dayOnUs && <Text style={text.footnote}>{t("connectAi.dayOnUs")}</Text>}
    </Layout>
  );
}

ConnectAi.PreviewProps = {
  agentName: "Atlas",
  connectUrl: "https://app.rerun.build/?panel=ai_providers",
  dayOnUs: true,
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies ConnectAiProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
