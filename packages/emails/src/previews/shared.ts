import type * as React from "react";
import { alertSampleUrl } from "../../assets";

// What the previews of every email share: the app they link to, and sample coworkers and templates.
export interface EmailPreview {
  id: string;
  group: string;
  label: string;
  element: React.ReactElement;
}

export const APP_URL = "https://app.rerun.build";
// The end-of-access notices are mandatory, so they carry no unsubscribe link at all.
export const BILLING_URL = `${APP_URL}/?billing=1`;

// Real published slugs, so the gallery shows the cards the endpoint actually captures rather
// than the generic fallback a slug nobody published resolves to.
export const RECOMMENDED = [
  {
    title: "Turn slow Shopify stock into bundles and campaigns",
    line: "Finds what has stopped selling and drafts the bundle and the campaign to move it",
    setupMinutes: 5,
    url: `${APP_URL}/?template=shopify-dead-stock-bundles`,
    imageUrl: `${APP_URL}/og/templates/shopify-dead-stock-bundles/email-card`,
  },
  {
    title: "Log Fireflies call notes to HubSpot weekly",
    line: "Files every call of the week on the right deal, once you have approved the batch",
    setupMinutes: 5,
    url: `${APP_URL}/?template=log-call-notes-to-hubspot`,
    imageUrl: `${APP_URL}/og/templates/log-call-notes-to-hubspot/email-card`,
  },
  {
    title: "Compile a daily news digest and send it via Gmail",
    line: "Ranks and summarises your sources every morning and drops the digest in your inbox",
    setupMinutes: 5,
    url: `${APP_URL}/?template=daily-news-digest-gmail`,
    imageUrl: `${APP_URL}/og/templates/daily-news-digest-gmail/email-card`,
  },
];

// The row the email falls back to when a capture is not there: no board on the template, or a
// screenshot that failed on the way out. Worth relooking at, it is also what a reader with images
// turned off comes closest to seeing.
export const RECOMMENDED_NO_IMAGE = RECOMMENDED.map(({ title, line, setupMinutes, url }) => ({ title, line, setupMinutes, url }));

export const NOTIFICATION = {
  portraitUrl: alertSampleUrl("portrait"),
  appUrl: APP_URL,
  conversationUrl: `${APP_URL}/?notification=preview`,
  unsubscribeUrl: `${APP_URL}/unsubscribe`,
};

export const CREW = ["Lead Scout", "Blog Writer", "Inbox Triage", "Weekly Report"];
