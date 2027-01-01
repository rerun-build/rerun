'use client'

import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'

import { cn } from '../cn'
import { MOTION } from '../motion'
import type { ExpertProject } from './profile'

export function ExpertProjects({ projects, action, className }: { projects: ExpertProject[]; action?: (project: ExpertProject) => ReactNode; className?: string }) {
    return (
        <div className={cn('grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 xl:grid-cols-3', className)}>
            <AnimatePresence initial={false}>
                {projects.map(project => (
                    <motion.figure key={project.id} layout {...MOTION.pop} className="flex min-w-0 flex-col gap-2">
                        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted ring-1 ring-border">
                            <img src={project.imageUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                            {action?.(project)}
                        </div>
                        <figcaption className="space-y-0.5 [overflow-wrap:anywhere]">
                            <p className="text-sm font-medium text-pretty text-foreground">{project.title}</p>
                            {project.line && <p className="text-xs text-pretty text-muted-foreground">{project.line}</p>}
                        </figcaption>
                    </motion.figure>
                ))}
            </AnimatePresence>
        </div>
    )
}
