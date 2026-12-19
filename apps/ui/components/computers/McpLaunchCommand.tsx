'use client'

import { mcpPlaceholderParts, type McpLaunch } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { LockKeyholeIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

const HIDDEN = '••••••••'

// The command exactly as the computer starts it: the executable on the first line, then each
// argument on its own line, so a space inside one argument cannot pass for two. A Vault secret is
// named, never shown: its value never reaches the browser. A `${VAR}` in an argument stands out: that
// part takes the value of the variable of the coworker that starts the server.
export function McpLaunchCommand({ launch, className }: { launch: Pick<McpLaunch, 'executable' | 'args' | 'env'>; className?: string }) {
    const t = useTranslations('computers.mcpLaunch')
    return (
        <div className={cn('overflow-hidden rounded-md bg-background font-mono text-xs', className)}>
            <div className="space-y-0.5 px-2.5 py-2">
                <p className="break-all text-foreground">{launch.executable}</p>
                {launch.args.map((arg, index) => (
                    <p key={index} className="break-all ps-4 whitespace-pre-wrap text-muted-foreground">
                        {arg === ''
                            ? '""'
                            : mcpPlaceholderParts(arg).map((part, partIndex) =>
                                  part.variable ? (
                                      <span key={partIndex} className="rounded bg-muted px-1 text-foreground">
                                          {part.text}
                                      </span>
                                  ) : (
                                      part.text
                                  )
                              )}
                    </p>
                ))}
            </div>
            {launch.env.length > 0 && (
                <div className="space-y-1 border-t border-border/60 px-2.5 py-2">
                    {launch.env.map(variable => (
                        <div key={variable.name} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="min-w-0 break-all text-foreground">{variable.name}</span>
                            {variable.fromVault ? (
                                <>
                                    <span className="shrink-0 tracking-widest text-muted-foreground" aria-label={t('hidden')}>
                                        {HIDDEN}
                                    </span>
                                    <Badge size="xs" tone="neutral" glow={false} className="ms-auto shrink-0 font-sans" leading={<LockKeyholeIcon className="size-2.5" />}>
                                        {t('vault')}
                                    </Badge>
                                </>
                            ) : (
                                <span className="min-w-0 break-all text-muted-foreground">{variable.value}</span>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
