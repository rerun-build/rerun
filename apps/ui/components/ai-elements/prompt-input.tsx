"use client";

import { useTranslations } from "next-intl";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  entriesFromDataTransfer,
  entriesFromFileList,
  type UploadEntry,
} from "@/lib/files/upload";
import { isComposerSendKey, useEnterKey } from "@/lib/chat/enter-key";
import { cn } from "@/lib/utils";
import type { ChatStatus, FileUIPart, SourceDocumentUIPart } from "ai";
import {
  CornerDownLeftIcon,
  PlusIcon,
  SquareIcon,
  UploadIcon,
  XIcon,
} from '@/lib/icons';
import { nanoid } from "nanoid";
import type {
  ChangeEventHandler,
  ClipboardEventHandler,
  ComponentProps,
  FormEvent,
  FormEventHandler,
  HTMLAttributes,
  KeyboardEventHandler,
  ReactNode,
  RefObject,
} from "react";
import {
  Children,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// ============================================================================
// Helpers
// ============================================================================

const withinSize = (maxFileSize?: number) => (file: File) =>
  maxFileSize ? file.size <= maxFileSize : true;

// Every file the size gate drops has to be named. Reporting only when the whole batch is rejected
// let a single oversized file vanish out of a valid drop with nothing said about it.
type PromptInputTranslator = ReturnType<typeof useTranslations<"chat.promptInput">>;

const reportOversized = (
  accepted: File[],
  sized: File[],
  t: PromptInputTranslator,
  onError?: (err: {
    code: "max_files" | "max_file_size" | "accept";
    message: string;
  }) => void
) => {
  const rejected = accepted.filter((file) => !sized.includes(file));
  if (rejected.length === 0) {
    return;
  }
  const names = rejected
    .slice(0, 2)
    .map((file) => file.name)
    .join(", ");
  onError?.({
    code: "max_file_size",
    message: t("tooLarge", { count: rejected.length, names, more: rejected.length - 2 }),
  });
};

// ============================================================================
// Component Context & Hooks
// ============================================================================

export interface AttachmentsContext {
  files: (FileUIPart & { id: string })[];
  add: (files: File[] | FileList) => void;
  remove: (id: string) => void;
  clear: () => void;
  openFileDialog: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
}

const LocalAttachmentsContext = createContext<AttachmentsContext | null>(null);

const DragOverContext = createContext(false);

export const usePromptInputDragOver = () => useContext(DragOverContext);

export const usePromptInputAttachments = () => {
  const context = useContext(LocalAttachmentsContext);
  if (!context) {
    throw new Error(
      "usePromptInputAttachments must be used within a PromptInput"
    );
  }
  return context;
};

// ============================================================================
// Referenced Sources (Local to PromptInput)
// ============================================================================

export interface ReferencedSourcesContext {
  sources: (SourceDocumentUIPart & { id: string })[];
  add: (sources: SourceDocumentUIPart[] | SourceDocumentUIPart) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export const LocalReferencedSourcesContext =
  createContext<ReferencedSourcesContext | null>(null);

export const usePromptInputReferencedSources = () => {
  const ctx = useContext(LocalReferencedSourcesContext);
  if (!ctx) {
    throw new Error(
      "usePromptInputReferencedSources must be used within a LocalReferencedSourcesContext.Provider"
    );
  }
  return ctx;
};

export interface PromptInputMessage {
  text: string;
  files: FileUIPart[];
}

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  "onSubmit" | "onError"
> & {
  // e.g., "image/*" or leave undefined for any
  accept?: string;
  multiple?: boolean;
  // When true, accepts drops anywhere on document. Default false (opt-in).
  globalDrop?: boolean;
  // Render a hidden input with given name and keep it in sync for native form posts. Default false.
  syncHiddenInput?: boolean;
  // Minimal constraints
  maxFiles?: number;
  // bytes
  maxFileSize?: number;
  onError?: (err: {
    code: "max_files" | "max_file_size" | "accept";
    message: string;
  }) => void;
  // Hand the original File objects to the caller. The attachment list only keeps object URLs, which
  // is enough to preview a file but not to upload one without reading it back into memory first.
  // `subDir` is the folder a dropped file came from, relative to the drop, and '' for a plain file.
  onAttach?: (added: (UploadEntry & { id: string })[]) => void;
  onRemoveAttachment?: (id: string) => void;
  // Without this, a rejected onSubmit is swallowed by the catch below and the failure is invisible.
  onSubmitError?: (error: unknown) => void;
  onSubmit: (
    message: PromptInputMessage,
    event: FormEvent<HTMLFormElement>
  ) => void | Promise<void>;
};

export const PromptInput = ({
  className,
  accept,
  multiple,
  globalDrop,
  syncHiddenInput,
  maxFiles,
  maxFileSize,
  onError,
  onAttach,
  onRemoveAttachment,
  onSubmitError,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const t = useTranslations("chat.promptInput");

  // Refs
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const [files, setFiles] = useState<(FileUIPart & { id: string })[]>([]);
  const [dragOver, setDragOver] = useState(false);

  // ----- Local referenced sources (always local to PromptInput)
  const [referencedSources, setReferencedSources] = useState<
    (SourceDocumentUIPart & { id: string })[]
  >([]);

  // Keep a ref to files for cleanup on unmount (avoids stale closure)
  const filesRef = useRef(files);

  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const openFileDialog = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const matchesAccept = useCallback(
    (f: File) => {
      if (!accept || accept.trim() === "") {
        return true;
      }

      const patterns = accept
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      return patterns.some((pattern) => {
        if (pattern.endsWith("/*")) {
          // e.g: image/* -> image/
          const prefix = pattern.slice(0, -1);
          return f.type.startsWith(prefix);
        }
        return f.type === pattern;
      });
    },
    [accept]
  );

  const addEntries = useCallback(
    (entries: UploadEntry[]) => {
      const accepted = entries.filter(({ file }) => matchesAccept(file));
      if (entries.length && accepted.length === 0) {
        onError?.({
          code: "accept",
          message: t("noMatchingFiles"),
        });
        return;
      }
      const fits = withinSize(maxFileSize);
      const sized = accepted.filter(({ file }) => fits(file));
      reportOversized(
        accepted.map(({ file }) => file),
        sized.map(({ file }) => file),
        t,
        onError
      );
      if (sized.length === 0) {
        return;
      }

      const capacity =
        typeof maxFiles === "number"
          ? Math.max(0, maxFiles - filesRef.current.length)
          : undefined;
      const capped =
        typeof capacity === "number" ? sized.slice(0, capacity) : sized;
      if (typeof capacity === "number" && sized.length > capacity) {
        onError?.({
          code: "max_files",
          message: t("tooManyFiles", { max: maxFiles ?? 0, rejected: sized.length - capacity }),
        });
      }
      if (capped.length === 0) {
        return;
      }

      // Ids and object URLs are built here rather than inside the setFiles updater: an updater only
      // runs synchronously while nothing else is queued on this fiber, so on a drop (which sets
      // dragOver first) the list handed to onAttach was still empty and nothing was ever uploaded.
      const attached = capped.map((entry) => ({ ...entry, id: nanoid() }));
      setFiles((prev) => [
        ...prev,
        ...attached.map(({ id, file, subDir }) => ({
          filename: subDir ? `${subDir}/${file.name}` : file.name,
          id,
          mediaType: file.type,
          type: "file" as const,
          url: URL.createObjectURL(file),
        })),
      ]);
      onAttach?.(attached);
    },
    [matchesAccept, maxFiles, maxFileSize, onAttach, onError, t]
  );

  const add = useCallback(
    (fileList: File[] | FileList) =>
      addEntries(entriesFromFileList(fileList)),
    [addEntries]
  );

  const remove = useCallback(
    (id: string) => {
      onRemoveAttachment?.(id);
      setFiles((prev) => {
        const found = prev.find((file) => file.id === id);
        if (found?.url) {
          URL.revokeObjectURL(found.url);
        }
        return prev.filter((file) => file.id !== id);
      });
    },
    [onRemoveAttachment]
  );

  const clearAttachments = useCallback(
    () =>
      setFiles((prev) => {
        for (const file of prev) {
          if (file.url) {
            URL.revokeObjectURL(file.url);
          }
        }
        return [];
      }),
    []
  );

  const clearReferencedSources = useCallback(
    () => setReferencedSources([]),
    []
  );

  const clear = useCallback(() => {
    clearAttachments();
    clearReferencedSources();
  }, [clearAttachments, clearReferencedSources]);

  // Note: File input cannot be programmatically set for security reasons
  // The syncHiddenInput prop is no longer functional
  useEffect(() => {
    if (syncHiddenInput && inputRef.current && files.length === 0) {
      inputRef.current.value = "";
    }
  }, [files, syncHiddenInput]);

  // Attach drop handlers on nearest form and document (opt-in)
  useEffect(() => {
    const form = formRef.current;
    if (!form) {
      return;
    }
    if (globalDrop) {
      // when global drop is on, let the document-level handler own drops
      return;
    }

    // Counted rather than set on enter and cleared on leave: dragenter/dragleave also fire when the
    // pointer crosses a child, so a boolean makes the overlay flicker over the composer's contents.
    let depth = 0;
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) {
        return;
      }
      depth += 1;
      setDragOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) {
        return;
      }
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        setDragOver(false);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
      depth = 0;
      setDragOver(false);
      if (!e.dataTransfer) {
        return;
      }
      // Read through the entries API rather than dataTransfer.files, which is empty for a folder.
      void entriesFromDataTransfer(e.dataTransfer).then((entries) => {
        if (entries.length > 0) {
          addEntries(entries);
        }
      });
    };
    form.addEventListener("dragenter", onDragEnter);
    form.addEventListener("dragleave", onDragLeave);
    form.addEventListener("dragover", onDragOver);
    form.addEventListener("drop", onDrop);
    return () => {
      form.removeEventListener("dragenter", onDragEnter);
      form.removeEventListener("dragleave", onDragLeave);
      form.removeEventListener("dragover", onDragOver);
      form.removeEventListener("drop", onDrop);
    };
  }, [addEntries, globalDrop]);

  useEffect(() => {
    if (!globalDrop) {
      return;
    }

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
      if (!e.dataTransfer) {
        return;
      }
      void entriesFromDataTransfer(e.dataTransfer).then((entries) => {
        if (entries.length > 0) {
          addEntries(entries);
        }
      });
    };
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", onDrop);
    };
  }, [addEntries, globalDrop]);

  useEffect(
    () => () => {
      for (const f of filesRef.current) {
        if (f.url) {
          URL.revokeObjectURL(f.url);
        }
      }
    },
    []
  );

  const handleChange: ChangeEventHandler<HTMLInputElement> = useCallback(
    (event) => {
      if (event.currentTarget.files) {
        add(event.currentTarget.files);
      }
      // Reset input value to allow selecting files that were previously removed
      event.currentTarget.value = "";
    },
    [add]
  );

  const attachmentsCtx = useMemo<AttachmentsContext>(
    () => ({
      add,
      clear: clearAttachments,
      fileInputRef: inputRef,
      files: files.map((item) => ({ ...item, id: item.id })),
      openFileDialog,
      remove,
    }),
    [files, add, remove, clearAttachments, openFileDialog]
  );

  const refsCtx = useMemo<ReferencedSourcesContext>(
    () => ({
      add: (incoming: SourceDocumentUIPart[] | SourceDocumentUIPart) => {
        const array = Array.isArray(incoming) ? incoming : [incoming];
        setReferencedSources((prev) => [
          ...prev,
          ...array.map((s) => ({ ...s, id: nanoid() })),
        ]);
      },
      clear: clearReferencedSources,
      remove: (id: string) => {
        setReferencedSources((prev) => prev.filter((s) => s.id !== id));
      },
      sources: referencedSources,
    }),
    [referencedSources, clearReferencedSources]
  );

  const handleSubmit: FormEventHandler<HTMLFormElement> = useCallback(
    async (event) => {
      event.preventDefault();

      const form = event.currentTarget;
      const text = (new FormData(form).get("message") as string) || "";

      // Reset form immediately after capturing text to avoid race condition
      // where user input during async blob conversion would be lost
      form.reset();

      try {
        // The parts keep their blob: URLs. Turning them into data URLs base64-encoded the whole file
        // into a string on the way out, which cost a third more memory than the file itself and was
        // only ever decoded straight back into a Blob.
        const submittedFiles: FileUIPart[] = files.map(({ id: _id, ...item }) => item);

        const result = onSubmit({ files: submittedFiles, text }, event);

        // Handle both sync and async onSubmit
        if (result instanceof Promise) {
          try {
            await result;
            clear();
          } catch (error) {
            // Don't clear on error - user may want to retry
            onSubmitError?.(error);
          }
        } else {
          // Sync function completed without throwing, clear inputs
          clear();
        }
      } catch (error) {
        // Don't clear on error - user may want to retry
        onSubmitError?.(error);
      }
    },
    [files, onSubmit, onSubmitError, clear]
  );

  const inner = (
    <TooltipProvider>
      <input
        accept={accept}
        aria-label={t("uploadFiles")}
        className="hidden"
        multiple={multiple}
        onChange={handleChange}
        ref={inputRef}
        title={t("uploadFiles")}
        type="file"
      />
      <form
        className={cn("w-full", className)}
        onSubmit={handleSubmit}
        ref={formRef}
        {...props}
      >
        <InputGroup surface={false} className="overflow-hidden has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-0">
          {children}
        </InputGroup>
      </form>
    </TooltipProvider>
  );

  const withReferencedSources = (
    <LocalReferencedSourcesContext.Provider value={refsCtx}>
      {inner}
    </LocalReferencedSourcesContext.Provider>
  );

  // Always provide LocalAttachmentsContext so children get validated add function
  return (
    <LocalAttachmentsContext.Provider value={attachmentsCtx}>
      <DragOverContext.Provider value={dragOver}>
        {withReferencedSources}
      </DragOverContext.Provider>
    </LocalAttachmentsContext.Provider>
  );
};

export const PromptInputDropOverlay = ({ label }: { label?: string }) => {
  const t = useTranslations("chat.promptInput");
  const dragOver = usePromptInputDragOver();
  if (!dragOver) {
    return null;
  }
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[inherit] border border-dashed border-brand bg-background/85">
      <span className="flex items-center gap-2 text-sm font-medium text-brand">
        <UploadIcon className="size-4" />
        {label ?? t("dropFiles")}
      </span>
    </div>
  );
};

export type PromptInputTextareaProps = ComponentProps<
  typeof InputGroupTextarea
>;

export const PromptInputTextarea = ({
  onChange,
  onKeyDown,
  onPaste,
  className,
  placeholder,
  ...props
}: PromptInputTextareaProps) => {
  const t = useTranslations("chat.promptInput");
  const attachments = usePromptInputAttachments();
  const enterKey = useEnterKey();
  const [isComposing, setIsComposing] = useState(false);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = useCallback(
    (e) => {
      // Call the external onKeyDown handler first
      onKeyDown?.(e);

      // If the external handler prevented default, don't run internal logic
      if (e.defaultPrevented) {
        return;
      }

      if (e.key === "Enter") {
        if (isComposing || !isComposerSendKey(e, enterKey)) {
          return;
        }
        e.preventDefault();

        // A usable submit button, wherever it sits in the form, is the signal that submitting is
        // allowed. When the composer only offers Stop controls there is none, and Enter must not
        // start a second, parallel run.
        const { form } = e.currentTarget;
        const submitButton = form?.querySelector(
          'button[type="submit"]:not([disabled])'
        ) as HTMLButtonElement | null;
        if (!submitButton) {
          return;
        }

        form?.requestSubmit();
      }

      // Remove last attachment when Backspace is pressed and textarea is empty
      if (
        e.key === "Backspace" &&
        e.currentTarget.value === "" &&
        attachments.files.length > 0
      ) {
        e.preventDefault();
        const lastAttachment = attachments.files.at(-1);
        if (lastAttachment) {
          attachments.remove(lastAttachment.id);
        }
      }
    },
    [onKeyDown, isComposing, enterKey, attachments]
  );

  const handlePaste: ClipboardEventHandler<HTMLTextAreaElement> = useCallback(
    (event) => {
      const items = event.clipboardData?.items;

      if (!items) {
        onPaste?.(event);
        return;
      }

      const files: File[] = [];

      for (const item of items) {
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) {
            files.push(file);
          }
        }
      }

      if (files.length > 0) {
        event.preventDefault();
        attachments.add(files);
      }

      // Files are claimed first; the caller's handler still sees the paste, already prevented.
      onPaste?.(event);
    },
    [attachments, onPaste]
  );

  const handleCompositionEnd = useCallback(() => setIsComposing(false), []);
  const handleCompositionStart = useCallback(() => setIsComposing(true), []);

  return (
    <InputGroupTextarea
      className={cn("field-sizing-content max-h-48 min-h-16", className)}
      dir="auto"
      name="message"
      onCompositionEnd={handleCompositionEnd}
      onCompositionStart={handleCompositionStart}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      placeholder={placeholder ?? t("placeholder")}
      {...props}
      onChange={onChange}
    />
  );
};

export type PromptInputHeaderProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  "align"
>;

export const PromptInputHeader = ({
  className,
  ...props
}: PromptInputHeaderProps) => (
  <InputGroupAddon
    align="block-end"
    className={cn("order-first flex-wrap gap-1", className)}
    {...props}
  />
);

export type PromptInputFooterProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  "align"
>;

export const PromptInputFooter = ({
  className,
  ...props
}: PromptInputFooterProps) => (
  <InputGroupAddon
    align="block-end"
    className={cn("justify-between gap-1", className)}
    {...props}
  />
);

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputTools = ({
  className,
  ...props
}: PromptInputToolsProps) => (
  <div
    className={cn("flex min-w-0 items-center gap-1", className)}
    {...props}
  />
);

export type PromptInputButtonTooltip =
  | string
  | {
      content: ReactNode;
      shortcut?: string;
      side?: ComponentProps<typeof TooltipContent>["side"];
    };

export type PromptInputButtonProps = ComponentProps<typeof InputGroupButton> & {
  tooltip?: PromptInputButtonTooltip;
};

export const PromptInputButton = ({
  variant = "ghost",
  className,
  size,
  tooltip,
  ...props
}: PromptInputButtonProps) => {
  const newSize =
    size ?? (Children.count(props.children) > 1 ? "sm" : "icon-sm");

  const button = (
    <InputGroupButton
      className={cn(className)}
      size={newSize}
      type="button"
      variant={variant}
      {...props}
    />
  );

  if (!tooltip) {
    return button;
  }

  const tooltipContent =
    typeof tooltip === "string" ? tooltip : tooltip.content;
  const shortcut = typeof tooltip === "string" ? undefined : tooltip.shortcut;
  const side = typeof tooltip === "string" ? "top" : (tooltip.side ?? "top");

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side={side}>
        {tooltipContent}
        {shortcut && (
          <span className="ms-2 text-muted-foreground">{shortcut}</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
};

export type PromptInputActionMenuProps = ComponentProps<typeof DropdownMenu>;
export const PromptInputActionMenu = (props: PromptInputActionMenuProps) => (
  <DropdownMenu {...props} />
);

export type PromptInputActionMenuTriggerProps = PromptInputButtonProps;

export const PromptInputActionMenuTrigger = ({
  className,
  children,
  ...props
}: PromptInputActionMenuTriggerProps) => (
  <DropdownMenuTrigger asChild>
    <PromptInputButton className={className} {...props}>
      {children ?? <PlusIcon className="size-4" />}
    </PromptInputButton>
  </DropdownMenuTrigger>
);

export type PromptInputActionMenuContentProps = ComponentProps<
  typeof DropdownMenuContent
>;
export const PromptInputActionMenuContent = ({
  className,
  ...props
}: PromptInputActionMenuContentProps) => (
  <DropdownMenuContent align="start" className={cn(className)} {...props} />
);

export type PromptInputActionMenuItemProps = ComponentProps<
  typeof DropdownMenuItem
>;
export const PromptInputActionMenuItem = ({
  className,
  ...props
}: PromptInputActionMenuItemProps) => (
  <DropdownMenuItem className={cn(className)} {...props} />
);

// Note: Actions that perform side-effects (like opening a file dialog)
// are provided in opt-in modules (e.g., prompt-input-attachments).

export type PromptInputSubmitProps = ComponentProps<typeof InputGroupButton> & {
  status?: ChatStatus;
  onStop?: () => void;
};

export const PromptInputSubmit = ({
  className,
  variant = "default",
  size = "icon-sm",
  status,
  onStop,
  onClick,
  children,
  ...props
}: PromptInputSubmitProps) => {
  const t = useTranslations("chat.promptInput");
  const isGenerating = status === "submitted" || status === "streaming";

  let Icon = <CornerDownLeftIcon className="size-4 rotate-90" />;

  if (status === "submitted") {
    Icon = <Spinner />;
  } else if (status === "streaming") {
    Icon = <SquareIcon className="size-4" />;
  } else if (status === "error") {
    Icon = <XIcon className="size-4" />;
  }

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGenerating && onStop) {
        e.preventDefault();
        onStop();
        return;
      }
      onClick?.(e);
    },
    [isGenerating, onStop, onClick]
  );

  return (
    <InputGroupButton
      aria-label={isGenerating ? t("stop") : t("submit")}
      className={cn(className)}
      onClick={handleClick}
      size={size}
      type={isGenerating && onStop ? "button" : "submit"}
      variant={variant}
      {...props}
    >
      {children ?? Icon}
    </InputGroupButton>
  );
};
