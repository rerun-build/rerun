import * as React from "react";
import type { Brand } from "@rerun/contracts";
import { AlertMessage } from "../components/AlertMessage";
import { emailTranslator, type EmailLocale } from "../i18n";

export interface RunAlertProps {
  kind: "failures" | "routine" | "approvals";
  /** What happened, already in the reader's language: the sentence the app shows. */
  sentence: string;
  /** Opens the app on the conversation, or on the alerts when there is none. */
  url: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

// An alert the reader set for themselves in Notifications: what crossed it, and where to look.
export default function RunAlert({ kind, sentence, url, appUrl, unsubscribeUrl, locale, brand }: RunAlertProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <AlertMessage
      hero={{ variant: kind === "approvals" ? "approval" : kind === "routine" ? "schedule" : "failed" }}
      heading={sentence}
      body={t("runAlert.body")}
      action={{ label: t(kind === "approvals" ? "runAlert.openRequests" : "runAlert.openRuns"), href: url }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    />
  );
}

RunAlert.PreviewProps = {
  kind: "failures",
  sentence: "3 runs failed in the last 24 hours.",
  url: "https://app.rerun.build/?notification=preview",
  appUrl: "https://app.rerun.build",
} satisfies RunAlertProps;
