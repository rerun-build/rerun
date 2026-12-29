'use client'

import { TemplateInstallSteps } from '@/components/templates/TemplateInstallSteps'
import { Button } from '@/components/ui/button'
import type { AgentShareCta } from '@/lib/agents/useAgentShareCta'

export function SharedInstallFooter({ cta }: { cta: AgentShareCta }) {
    return (
        <div className="flex flex-col gap-3 border-t bg-muted/50 px-5 py-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {cta.steps.length > 1 && <TemplateInstallSteps steps={cta.steps} />}
            <Button className="w-full" loading={cta.pending} disabled={!!cta.disabledReason} onClick={cta.run}>
                {cta.label}
            </Button>
            {(cta.disabledReason || cta.note) && <p className="text-center text-xs text-muted-foreground">{cta.disabledReason ?? cta.note}</p>}
        </div>
    )
}
