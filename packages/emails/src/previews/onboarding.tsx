import AgentIdle from "../../emails/agent-idle";
import AgentRecommendations from "../../emails/agent-recommendations";
import AutomateAgent from "../../emails/automate-agent";
import ConnectAi from "../../emails/connect-ai";
import OnboardingResume from "../../emails/onboarding-resume";
import TeamInvite from "../../emails/team-invite";
import { type EmailPreview, APP_URL, RECOMMENDED, RECOMMENDED_NO_IMAGE } from "./shared";

// Getting a workspace going: picking up the onboarding, coworkers to add, an idle coworker, the team.
export const ONBOARDING_PREVIEWS: EmailPreview[] = [
  {
    id: "connect-ai",
    group: "Trial calendar",
    label: "Plug in your AI",
    element: <ConnectAi agentName="Atlas" connectUrl={`${APP_URL}/?panel=ai_providers`} dayOnUs appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "onboarding-resume/named",
    group: "Onboarding resume",
    label: "Name known",
    element: (
      <OnboardingResume
        firstName="Clément"
        step="team"
        resumeUrl={APP_URL}
        videoUrl="https://www.youtube.com/watch?v=4xhNC4LXwNw"
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "onboarding-resume/anonymous",
    group: "Onboarding resume",
    label: "No name",
    element: (
      <OnboardingResume
        firstName={null}
        resumeUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/three",
    group: "Coworker recommendations",
    label: "Three picks",
    element: (
      <AgentRecommendations
        companyName="Acme"
        websiteDomain="acme.com"
        templates={RECOMMENDED}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/two",
    group: "Coworker recommendations",
    label: "Two picks, no site",
    element: (
      <AgentRecommendations
        companyName={null}
        websiteDomain={null}
        templates={RECOMMENDED.slice(0, 2)}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/no-card",
    group: "Coworker recommendations",
    label: "No captured card",
    element: (
      <AgentRecommendations
        companyName="Acme"
        websiteDomain="acme.com"
        templates={RECOMMENDED_NO_IMAGE}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-idle/default",
    group: "Coworker idle",
    label: "Never ran",
    element: (
      <AgentIdle
        agentName="Atlas"
        createdLabel="3 hours ago"
        agentUrl={`${APP_URL}/?agent=8f2b`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "team-invite/default",
    group: "Team invite",
    label: "First result",
    element: (
      <TeamInvite
        workspaceName="Acme"
        agentName="Atlas"
        inviteUrl={`${APP_URL}/?members=1`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "automate-agent/with-result",
    group: "Automate coworker",
    label: "With last result",
    element: (
      <AutomateAgent
        agentName="Atlas"
        manualRuns={4}
        periodLabel="the last two weeks"
        lastResult="Checked 84 invoices against the Stripe payouts, 2 did not match and are listed in the Notion page."
        scheduleUrl={`${APP_URL}/?agent=8f2b`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "automate-agent/bare",
    group: "Automate coworker",
    label: "No last result",
    element: (
      <AutomateAgent
        agentName="Atlas"
        manualRuns={2}
        periodLabel="the last week"
        scheduleUrl={`${APP_URL}/?agent=8f2b`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
];
