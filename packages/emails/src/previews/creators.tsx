import CreatorInvite from "../../emails/creator-invite";
import CreatorPitch from "../../emails/creator-pitch";
import { type EmailPreview, APP_URL } from "./shared";

export const CREATOR_INVITE_PREVIEWS: EmailPreview[] = [
  {
    id: "creator-invite/outreach",
    group: "Creator invite",
    label: "Outreach",
    element: (
      <CreatorInvite
        firstName="Alex"
        joinUrl={`${APP_URL}/creator/join/q3qmbe89`}
        appUrl={APP_URL}
        context="outreach"
        cardImageUrl={`${APP_URL}/experts/alex-mercier/card.png`}
        unsubscribeUrl="https://rerun.build/community/experts/unsubscribe/q3qmbe89"
      />
    ),
  },
  {
    id: "creator-invite/application",
    group: "Creator invite",
    label: "Application accepted",
    element: (
      <CreatorInvite
        firstName="Alex"
        joinUrl={`${APP_URL}/creator/join/q3qmbe89`}
        appUrl={APP_URL}
        context="application"
        cardImageUrl={`${APP_URL}/experts/alex-mercier/card.png`}
      />
    ),
  },
];

export const CREATOR_PITCH_PREVIEWS: EmailPreview[] = [
  {
    id: "creator-pitch/named-agent",
    group: "Creator pitch",
    label: "With a coworker",
    element: (
      <CreatorPitch
        firstName="Clément"
        agentName="Atlas"
        creatorUrl={`${APP_URL}/creator`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "creator-pitch/bare",
    group: "Creator pitch",
    label: "No coworker named",
    element: (
      <CreatorPitch
        firstName={null}
        agentName={null}
        creatorUrl={`${APP_URL}/creator`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
];
