"use client";

import { CUE_MOTION, PendingHitlPill } from "@/components/chat/PendingHitlPill";
import { Button } from "@/components/ui/button";
import { bringBlockIn } from "@/hooks/useArriveByTop";
import { usePendingInView } from "@/hooks/usePendingInView";
import { scrollCueOf, type PendingHitlSummary } from "@/lib/chat/hitl-cue";
import { cn } from "@/lib/utils";
import { ArrowDownIcon } from '@/lib/icons';
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import type { ComponentProps, RefObject } from "react";
import { useCallback, useLayoutEffect } from "react";
import { StickToBottom, type StickToBottomContext, useStickToBottomContext } from "use-stick-to-bottom";

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export type ConversationHandle = StickToBottomContext;

export const Conversation = ({ className, ...props }: ConversationProps) => (
  <StickToBottom
    className={cn("relative flex-1 overflow-y-hidden", className)}
    initial="smooth"
    // A reply being written is followed by one scroll per update: a glide reads and writes the scroll
    // position on every frame for as long as the reply lasts (RER-1389).
    resize="instant"
    role="log"
    {...props}
  />
);

export type ConversationContentProps = ComponentProps<
  typeof StickToBottom.Content
>;

export const ConversationContent = ({
  className,
  ...props
}: ConversationContentProps) => {
  usePublishedScrollbarGutter();
  return (
    <StickToBottom.Content
      className={cn("flex flex-col gap-6 p-4", className)}
      {...props}
    />
  );
};

// The thread of a framed chat, as wide as the field under it: the footer pads 12px around a field capped
// at --chat-column (AgentChatFooter, ForemanComposerSlot), while the scroller also reserves a scrollbar
// gutter on both edges. The thread pads 12px less that gutter and takes the column plus that padding, so
// the edges of the bubbles fall on the edges of the field. The pad never drops under the 8px a message row
// bleeds out (SelectableMessage): a thread filling its pane beside a classic scrollbar sits 4px in instead
// of scrolling sideways. Under md the thread keeps its 16px.
export const CHAT_THREAD_COLUMN =
  "mx-auto w-full max-w-[calc(var(--chat-column,100%)_+_2_*_var(--thread-pad))] px-(--thread-pad) [--thread-pad:max(0.5rem,calc(0.75rem_-_var(--chat-gutter,0px)))] max-md:px-4";

// use-stick-to-bottom gives its scroller `scrollbar-gutter: stable both-edges`: one gutter's width, 0 with
// overlay scrollbars, is published on it as --chat-gutter.
function usePublishedScrollbarGutter() {
  const { scrollRef } = useStickToBottomContext();
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const publish = () => scroller.style.setProperty("--chat-gutter", `${(scroller.offsetWidth - scroller.clientWidth) / 2}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollRef]);
}

export type ConversationEmptyStateProps = ComponentProps<"div"> & {
  title?: string;
  description?: string;
  icon?: React.ReactNode;
};

export const ConversationEmptyState = ({
  className,
  title,
  description,
  icon,
  children,
  ...props
}: ConversationEmptyStateProps) => {
  const t = useTranslations("chat.conversation");
  const shownTitle = title ?? t("emptyTitle");
  const shownDescription = description ?? t("emptyDescription");
  return (
  <div
    className={cn(
      "flex size-full flex-col items-center justify-center gap-3 p-8 text-center",
      className
    )}
    {...props}
  >
    {children ?? (
      <>
        {icon && <div className="text-muted-foreground">{icon}</div>}
        <div className="space-y-1">
          <h3 className="font-medium text-sm">{shownTitle}</h3>
          {shownDescription && (
            <p className="text-muted-foreground text-sm">{shownDescription}</p>
          )}
        </div>
      </>
    )}
  </div>
  );
};

export type PendingHitlCue = {
  key: string;
  summary: PendingHitlSummary;
  blockRef: RefObject<HTMLElement | null>;
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button> & {
  pending?: PendingHitlCue | null;
};

export const ConversationScrollButton = ({
  className,
  pending = null,
  ...props
}: ConversationScrollButtonProps) => {
  const t = useTranslations("chat.conversation");
  const context = useStickToBottomContext();
  const { isAtBottom, scrollToBottom, scrollRef } = context;
  const visibility = usePendingInView(scrollRef, pending?.blockRef, pending?.key ?? null);
  const cue = scrollCueOf({
    pending: !!pending && visibility !== "absent",
    pendingInView: visibility === "in-view",
    atBottom: isAtBottom,
  });
  const handleScrollToBottom = useCallback(() => {
    scrollToBottom();
  }, [scrollToBottom]);

  const jumpToPending = () => {
    const blockEl = pending?.blockRef.current;
    if (!blockEl) return;
    bringBlockIn(context, blockEl, "smooth");
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-4">
      <AnimatePresence initial={false} mode="popLayout">
        {cue === "arrow" && (
          <motion.div key="arrow" {...CUE_MOTION} className="pointer-events-auto">
            <Button
              className={cn("rounded-full dark:bg-background dark:hover:bg-muted", className)}
              onClick={handleScrollToBottom}
              size="icon"
              type="button"
              variant="outline"
              aria-label={t("scrollToLatest")}
              {...props}
            >
              <ArrowDownIcon className="size-4" />
            </Button>
          </motion.div>
        )}
        {cue === "pill" && pending && (
          <motion.div key="pill" {...CUE_MOTION} className="pointer-events-auto flex max-w-full justify-center">
            <PendingHitlPill summary={pending.summary} onJump={jumpToPending} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
