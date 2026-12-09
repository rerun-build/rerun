import LifetimeCode from "../../emails/lifetime-code";
import PartnerOffer from "../../emails/partner-offer";
import SignInCode from "../../emails/sign-in-code";
import PublishedAccessCode from "../../emails/published-access-code";
import WorkspaceInvite from "../../emails/workspace-invite";
import { type EmailPreview, APP_URL } from "./shared";

// The ways in: an invitation, a code, an offer.
export const ACCESS_PREVIEWS: EmailPreview[] = [
  {
    id: "workspace-invite/with-inviter",
    group: "Workspace invite",
    label: "With inviter",
    element: (
      <WorkspaceInvite
        workspaceName="Acme Inc."
        inviteUrl={`${APP_URL}/invite/abc123`}
        invitedByEmail="ada@acme.com"
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "workspace-invite/anonymous",
    group: "Workspace invite",
    label: "Without inviter",
    element: (
      <WorkspaceInvite
        workspaceName="Acme Inc."
        inviteUrl={`${APP_URL}/invite/abc123`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "sign-in-code/default",
    group: "Sign-in code",
    label: "Code and link",
    element: (
      <SignInCode
        code="482913"
        signInUrl={`${APP_URL}/auth/confirm?token_hash=abc123&type=magiclink`}
        expiresInMinutes={15}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "published-access-code/default",
    group: "Published page code",
    label: "Invited visitor",
    element: (
      <PublishedAccessCode
        code="482913"
        workspaceName="Acme"
        pageTitle="Q3 proposal for Northwind"
        expiresInMinutes={10}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "lifetime-code/default",
    group: "Lifetime code",
    label: "Bought on rerun.build",
    element: (
      <LifetimeCode
        code="RERUN-7KQ4-M2XW-9HTD"
        redeemUrl={`${APP_URL}/redeem?code=RERUN-7KQ4-M2XW-9HTD`}
        appUrl={APP_URL}
      />
    ),
  },
  {
    id: "partner-offer/default",
    group: "Partner offer",
    label: "Paid, to activate",
    element: <PartnerOffer partner="JoinSecret" months={3} claimUrl={`${APP_URL}/offer/claim?session_id=cs_live_a1B2c3`} appUrl={APP_URL} />,
  },
];
