import * as React from "react";
import { Heading, Link, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text, theme } from "../theme";

export interface ConnectToolProps {
  agentName: string;
  /** The tool they ticked at sign-up, by name. Absent, the email speaks of LinkedIn and WhatsApp. */
  toolName?: string;
  connectUrl: string;
  /** The Academy video on building an outreach coworker. */
  videoUrl?: string;
  /** Whether connecting a work tool still adds a trial day. */
  dayOnUs: boolean;
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/** The fourth day of a trial whose AI is in and whose coworkers touch none of the person's tools. */
export default function ConnectTool({ agentName, toolName, connectUrl, videoUrl, dayOnUs, boardUrl, appUrl, unsubscribeUrl, locale, brand }: ConnectToolProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("connectTool.preview")} hero={{ scene: "automate-agent", board: boardUrl }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{toolName ? t("connectTool.headingNamed", { tool: toolName, agentName }) : t("connectTool.heading", { agentName })}</Heading>
      <Text style={text.paragraph}>
        {toolName ? t.rich("connectTool.bodyNamed", { tool: toolName, agentName, strong }) : t.rich("connectTool.body", { agentName, strong })}
      </Text>
      <Section style={cta}>
        <Button brand={brand} href={connectUrl}>{t("connectTool.button")}</Button>
      </Section>
      {videoUrl && (
        <Text style={text.footnote}>
          {t.rich("connectTool.video", {
            video: (chunks) => (
              <Link href={videoUrl} style={link}>
                {chunks}
              </Link>
            ),
          })}
        </Text>
      )}
      {dayOnUs && <Text style={text.footnote}>{t("connectTool.dayOnUs")}</Text>}
    </Layout>
  );
}

ConnectTool.PreviewProps = {
  agentName: "Atlas",
  toolName: "Gmail",
  connectUrl: "https://app.rerun.build/?panel=vault",
  videoUrl: "https://www.youtube.com/watch?v=QjsCTyKBfSk",
  dayOnUs: true,
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies ConnectToolProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};

const link: React.CSSProperties = {
  color: theme.text.muted,
  textDecoration: "underline",
};
