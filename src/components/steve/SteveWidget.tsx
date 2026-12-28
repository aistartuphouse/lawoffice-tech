"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  CalendarDays,
  Download,
  FileSpreadsheet,
  FileText,
  LifeBuoy,
  Pause,
  Play,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { openContact } from "@/components/shell/SiteFooter";
import { Leaves } from "@/components/ui/Leaves";
import { Markdown } from "@/components/ui/Markdown";
import { asksForFile } from "@/lib/assistant/file-request";
import type {
  SteveGuidance,
  SteveNotice,
  SteveQuestion,
  SteveSuggestion,
} from "@/lib/assistant/guidance";
import type { ConciergeReply } from "@/lib/assistant/concierge";
import { formatDay } from "@/lib/client/case-overview";
import type {
  ChatAttachment,
  MatterChatMessage,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserRole,
} from "@/lib/domain/types";
import { SteveAvatar, type SteveMood } from "./SteveAvatar";

interface Line {
  id: string;
  from: "me" | "steve";
  text: string;
  citations?: SourceQuoteAnchor[];
  attachments?: ChatAttachment[];
  links?: ConciergeReply["links"];
}

interface SteveWidgetProps {
  /** Missing on public pages, where nobody is signed in. */
  role?: UserRole;
  openCase?: { id: string; title: string; updatedAt: string };
  /** On pages with a form to fill in, Steve shows his count but doesn't pop up over it. */
  quiet?: boolean;
  /** A new object each time something on the page asks for Steve. */
  request?: { refId?: string } | null;
  onNotice?: (notice: SteveNotice) => void;
  onInspectAnchor?: (anchor: SourceQuoteAnchor) => void;
  /** Shows a file from the open case in its viewer. */
  onOpenFile?: (documentId: string) => void;
  onUpload?: (workItemId?: string) => void;
  onHireAttorney?: () => void;
  onOpenMessages?: () => void;
  onFollowLink?: (href: string) => void;
  onWorkspaceUpdated?: (ws: MatterWorkspace) => void;
}

/** How long he speaks up before it is left as an unread message. */
const PROMPT_MS = 10_000;

/** What the reader already dismissed during this visit, so he doesn't repeat himself. */
const quieted = new Set<string>();
/** What they have seen in his panel during this visit. */
const seen = new Set<string>();
/** Moves on with each case opened, so he doesn't offer the same thing every time. */
let turn = 0;
/** One save at a time: each one reads what the last one stored. */
let saving: Promise<unknown> = Promise.resolve();

/** Remembered on the account, so it stays that way on every device. */
function remember(field: "acknowledge" | "read", list: SteveNotice[]) {
  for (const id of new Set(list.map((n) => n.matterId))) {
    saving = saving.then(() =>
      fetch(`/api/matters/${id}/assistant`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [field]: list
            .filter((n) => n.matterId === id)
            .map(({ key, signature }) => ({ key, signature })),
        }),
      }).catch(() => null)
    );
  }
}

const noticeId = (n: SteveNotice) => `${n.matterId}|${n.key}|${n.signature}`;

/** Steve, on every page. He only ever sees what the signed-in person may see. */
export function SteveWidget({
  role,
  openCase,
  quiet = false,
  request,
  onNotice,
  onInspectAnchor,
  onOpenFile,
  onUpload,
  onHireAttorney,
  onOpenMessages,
  onFollowLink,
  onWorkspaceUpdated,
}: SteveWidgetProps) {
  const caseId = openCase?.id;
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [guidance, setGuidance] = useState<SteveGuidance | null>(null);
  const [notices, setNotices] = useState<SteveNotice[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answering, setAnswering] = useState(false);
  const [mood, setMood] = useState<SteveMood>("idle");
  const [, rerender] = useState(0);
  /** The page the notices belong to: a case, or "" for the rest of the portal. */
  const [loadedFor, setLoadedFor] = useState<string>();
  /** What he said last on this page: one of the notices, or a suggestion. */
  const [prompt, setPrompt] = useState<{ noticeId?: string; suggestion?: SteveSuggestion }>();
  const [speaking, setSpeaking] = useState(false);
  const [unheard, setUnheard] = useState(false);
  /** Answers that arrived while his panel was closed. */
  const [missed, setMissed] = useState(0);
  /** The reader is on the prompt, so it stays. */
  const [held, setHeld] = useState(false);
  /** Asked once the earlier conversation is on screen. */
  const [queued, setQueued] = useState<string>();
  const [historyReady, setHistoryReady] = useState(false);
  const announced = useRef<Set<string> | null>(null);
  const here = useRef({ caseId, open });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    here.current = { caseId, open };
  }, [caseId, open]);

  const refresh = useCallback(async () => {
    if (!role) return;
    try {
      const res = await fetch(caseId ? `/api/matters/${caseId}/assistant` : "/api/assistant", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { guidance?: SteveGuidance; notices?: SteveNotice[] };
      if (here.current.caseId !== caseId) return;
      setGuidance(data.guidance ?? null);
      setNotices(data.guidance?.notices ?? data.notices ?? []);
      setLoadedFor(caseId ?? "");
    } catch {
      // Nudges are extra: the page works without them.
    }
  }, [role, caseId]);

  useEffect(() => {
    setGuidance(null);
    setNotices([]);
    setLines([]);
    setError(null);
    setAnswering(false);
    setLoadedFor(undefined);
    setPrompt(undefined);
    setSpeaking(false);
    setUnheard(false);
    setHeld(false);
    setMissed(0);
    setQueued(undefined);
    announced.current = null;
  }, [caseId]);
  // The case's own update time tells him when there may be something new.
  useEffect(() => void refresh(), [refresh, openCase?.updatedAt]);

  useEffect(() => {
    setHistoryReady(!caseId);
    if (!open || !caseId) return;
    let current = true;
    fetch(`/api/matters/${caseId}/chat`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { messages: MatterChatMessage[] }) => {
        if (current) setLines((prev) => (prev.length ? prev : data.messages.map(toLine)));
      })
      .catch((err) => {
        console.error("[steve] history:", err);
        if (current) setError("I couldn't load our earlier conversation. You can still ask me something new.");
      })
      .finally(() => current && setHistoryReady(true));
    return () => {
      current = false;
    };
  }, [open, caseId]);

  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  // Focus follows the panel: into it when it opens, back to the button after.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
    else if (wasOpen.current) pillRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // A dialog on top closes first.
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) hide();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, hide]);

  useEffect(() => {
    if (!request) return;
    show();
    if (role === "client") setAnswering(true);
    // Runs for each new request only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => {
    const log = logRef.current;
    if (log && lines.length > 0) log.scrollTop = log.scrollHeight;
  }, [lines, busy, open]);

  useEffect(() => {
    if (mood !== "happy") return;
    const timer = setTimeout(() => setMood("idle"), 2600);
    return () => clearTimeout(timer);
  }, [mood]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setMood("thinking");
    setInput("");
    const mine: Line = { id: `me-${Date.now()}`, from: "me", text };
    setLines((l) => [...l, mine]);
    try {
      const res = await fetch(caseId ? `/api/matters/${caseId}/chat` : "/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        assistantMessage?: MatterChatMessage;
        reply?: ConciergeReply;
        error?: string;
      };
      if (!res.ok || (!data.assistantMessage && !data.reply)) throw new Error(data.error);
      if (here.current.caseId !== caseId) {
        // The answer is kept with the case it was asked on.
        setBusy(false);
        setMood("idle");
        return;
      }
      if (!here.current.open) setMissed((n) => n + 1);
      setLines((l) => [
        ...l,
        data.assistantMessage
          ? toLine(data.assistantMessage)
          : { id: `st-${Date.now()}`, from: "steve", text: data.reply!.text, links: data.reply!.links },
      ]);
      setMood("happy");
    } catch (err) {
      setLines((l) => l.filter((x) => x !== mine));
      setInput(text);
      setMood("idle");
      setError((err instanceof Error && err.message && !/fetch/i.test(err.message) && err.message) || "I couldn't answer that. Please try again.");
    }
    setBusy(false);
  }

  async function clear() {
    setError(null);
    if (caseId) {
      const res = await fetch(`/api/matters/${caseId}/chat`, { method: "DELETE" }).catch(() => null);
      if (!res?.ok) {
        setError("The conversation wasn't cleared. Please try again.");
        return;
      }
    }
    setLines([]);
  }

  async function patch(body: Record<string, unknown>) {
    if (!caseId) return;
    const request = saving.then(() =>
      fetch(`/api/matters/${caseId}/assistant`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null)
    );
    saving = request;
    const res = await request;
    const data = (await res?.json().catch(() => null)) as { guidance?: SteveGuidance } | null;
    if (res?.ok && data?.guidance) {
      setGuidance(data.guidance);
      setNotices(data.guidance.notices);
    } else setError("That wasn't saved. Please try again.");
  }

  function acknowledge(list: SteveNotice[]) {
    list.forEach((n) => quieted.add(noticeId(n)));
    rerender((n) => n + 1);
    remember("acknowledge", list);
  }

  function hush() {
    setSpeaking(false);
    setUnheard(false);
    setHeld(false);
  }

  function take(suggestion: SteveSuggestion) {
    hush();
    setPrompt(undefined);
    if (suggestion.ask) {
      setQueued(suggestion.ask);
      show();
    } else {
      setOpen(false);
      onUpload?.();
    }
  }

  function follow(notice: SteveNotice) {
    hush();
    acknowledge([notice]);
    if (notice.action.target === "question" && notice.matterId === caseId) {
      setAnswering(true);
      show();
    } else {
      setOpen(false);
      onNotice?.(notice);
    }
  }

  const writing = busy && Boolean(caseId) && asksForFile(lines.at(-1)?.text ?? "");
  const waiting = notices.filter((n) => !quieted.has(noticeId(n)));
  const urgent = waiting.filter((n) => n.level === "urgent");
  const isUnread = (n: SteveNotice) => !n.read && !seen.has(noticeId(n));
  const unread = waiting.filter((n) => isUnread(n) || (unheard && noticeId(n) === prompt?.noticeId));
  const suggestion = prompt?.suggestion;
  const count = unread.length + (suggestion && unheard ? 1 : 0) + missed;
  const spoken = waiting.find((n) => noticeId(n) === prompt?.noticeId);
  const bubble = speaking && !quiet && urgent.length === 0 ? spoken ?? suggestion : undefined;
  const alarmed = unread.some((n) => n.level !== "standard");
  const question = guidance?.question ?? null;
  const listed = waiting.filter((n) => n.key !== "question").slice(0, 4);

  // He speaks up on entering a case, and again only when something new comes in.
  const waitingIds = waiting.map(noticeId).join();
  useEffect(() => {
    if (!role || loadedFor !== (caseId ?? "")) return;
    const entering = announced.current === null;
    const known = (announced.current ??= new Set());
    const fresh = waiting.filter((n) => !known.has(noticeId(n)) && isUnread(n));
    // The urgent window or his open panel already says it.
    if (open || urgent.length > 0) {
      if (open) waiting.forEach((n) => known.add(noticeId(n)));
      return;
    }
    if (quiet) {
      if (entering) announced.current = null;
      return;
    }
    const first = (list: SteveNotice[]) => list.find((n) => n.level === "important") ?? list[0];
    const notice = first(fresh) ?? (entering && caseId ? first(waiting) : undefined);
    const offers = guidance?.suggestions ?? [];
    const offer = !notice && entering && caseId && offers.length ? offers[turn++ % offers.length] : undefined;
    waiting.forEach((n) => known.add(noticeId(n)));
    if (!notice && !offer) return;
    setPrompt(notice ? { noticeId: noticeId(notice) } : { suggestion: offer });
    setSpeaking(true);
    setUnheard(true);
    // The other values are read as they are when one of these changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, caseId, loadedFor, waitingIds, open, quiet]);

  useEffect(() => {
    if (!speaking || held || !bubble) return;
    const timer = setTimeout(() => setSpeaking(false), PROMPT_MS);
    return () => clearTimeout(timer);
  }, [speaking, held, bubble]);

  // Opening his panel is reading what he had to say.
  useEffect(() => {
    if (!open || !role) return;
    hush();
    setMissed(0);
    const list = waiting.filter(isUnread);
    if (list.length === 0) return;
    list.forEach((n) => seen.add(noticeId(n)));
    remember("read", list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, role, waitingIds]);

  useEffect(() => {
    if (!open || !queued || !historyReady || busy) return;
    setQueued(undefined);
    void ask(queued);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queued, historyReady, busy]);

  if (!mounted) return null;

  return createPortal(
    <div className={`lot-scope st-root ${role === "attorney" || role === "staff" ? "lot-theme-attorney" : "lot-theme-client"}`}>
      {urgent.length > 0 && !open && (
        <UrgentDialog
          notices={urgent}
          onFollow={follow}
          onAcknowledge={() => acknowledge(urgent)}
        />
      )}

      {!open ? (
        <div className="st-dock">
          {bubble && (
            <div
              role="status"
              data-testid="steve-prompt"
              className={`st-bubble ${spoken?.level ?? "standard"}`}
              onMouseEnter={() => setHeld(true)}
              onMouseLeave={() => setHeld(false)}
              onFocus={() => setHeld(true)}
              onBlur={() => setHeld(false)}
            >
              <Leaves like="corner" />
              <button
                type="button"
                onClick={() => {
                  hush();
                  if (spoken) acknowledge([spoken]);
                  else setPrompt(undefined);
                }}
                aria-label="Dismiss"
                className="st-bubble-close"
              >
                <X aria-hidden="true" />
              </button>
              {!caseId && spoken && <strong>{spoken.caseTitle}</strong>}
              <p>{bubble.text}</p>
              <button
                type="button"
                onClick={() => (spoken ? follow(spoken) : suggestion && take(suggestion))}
                className="st-bubble-go"
              >
                {spoken?.action.label ?? suggestion?.label}
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            ref={pillRef}
            type="button"
            onClick={show}
            data-testid="open-steve"
            className="st-pill"
            aria-label={count ? `Ask Steve, ${count} unread` : "Ask Steve"}
          >
            <SteveAvatar
              size={64}
              mood={alarmed ? "alert" : mood}
              siren={alarmed}
            />
            <span>Ask Steve</span>
            {count > 0 && (
              <span key={count} className="cp-unread" aria-hidden="true">
                {count > 9 ? "9+" : count}
              </span>
            )}
          </button>
        </div>
      ) : (
        <section
          aria-labelledby={titleId}
          data-testid="steve-panel"
          className="st-panel"
        >
          <Leaves like="corner" />
          <header>
            <SteveAvatar size={52} mood={busy ? "thinking" : mood} />
            <div>
              <h2 id={titleId}>Steve</h2>
              <p>AI Case Assistant</p>
            </div>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={() => void clear()}
                aria-label="Clear conversation"
                title="Clear conversation"
                className="cp-icon-btn"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={hide}
              aria-label="Close Steve"
              title="Close"
              className="cp-icon-btn"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </header>

          <div ref={logRef} className="st-log" aria-live="polite">
            {(listed.length > 0 || suggestion) && !answering && (
              <ul className="st-waiting" aria-label="From Steve">
                {listed.map((n) => (
                  <li key={noticeId(n)} className={n.level}>
                    <button type="button" onClick={() => follow(n)}>
                      <span>
                        {!caseId && <strong>{n.caseTitle}</strong>}
                        {n.text}
                      </span>
                      <em>{n.action.label}</em>
                    </button>
                  </li>
                ))}
                {suggestion && (
                  <li>
                    <button type="button" onClick={() => take(suggestion)}>
                      <span>{suggestion.text}</span>
                      <em>{suggestion.label}</em>
                    </button>
                  </li>
                )}
              </ul>
            )}

            {role === "client" && caseId && guidance && (answering || question || guidance.paused) && (
              <QuestionCard
                key={question?.key ?? "none"}
                matterId={caseId}
                guidance={guidance}
                question={question}
                onSaved={(data) => {
                  setGuidance(data.guidance);
                  setNotices(data.guidance.notices);
                  setMood("happy");
                  if (data.workspace) onWorkspaceUpdated?.(data.workspace);
                }}
                onSkip={() => question && void patch({ skip: question.key })}
                onPause={(paused) => void patch({ paused })}
                onUpload={() => {
                  setOpen(false);
                  onUpload?.(question?.workItemId);
                }}
              />
            )}

            {lines.length === 0 && (
              <p>
                {!role
                  ? "Hi, I'm Steve. Ask me how LawOffice.tech works, what it costs or how to begin."
                  : caseId
                    ? "Hi, I'm Steve. Ask me anything about this case and I will show you the page I found it on."
                    : "Hi, I'm Steve. I can find cases, dates and messages for you."}
              </p>
            )}

            {lines.map((l) => (
              <article key={l.id} className={l.from}>
                {l.from === "me" ? <p className="st-mine">{l.text}</p> : <Markdown text={l.text} />}
                {caseId && l.attachments && l.attachments.length > 0 && (
                  <ul aria-label="Files">
                    {l.attachments.map((a) => (
                      <li key={a.id}>
                        <SentFile matterId={caseId} file={a} onOpenFile={onOpenFile} />
                      </li>
                    ))}
                  </ul>
                )}
                {l.links && l.links.length > 0 && (
                  <ul>
                    {l.links.map((k) => (
                      <li key={k.href + k.label}>
                        <a
                          href={k.href}
                          onClick={(e) => {
                            if (!onFollowLink || !k.href.startsWith("/portal") || e.ctrlKey || e.metaKey) return;
                            e.preventDefault();
                            setOpen(false);
                            onFollowLink(k.href);
                          }}
                        >
                          <span>{k.label}</span>
                          {k.detail && <small>{k.detail}</small>}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {l.citations && l.citations.length > 0 && (
                  <ul>
                    {l.citations.map((c, i) => (
                      <li key={i}>
                        <button type="button" onClick={() => onInspectAnchor?.(c)}>
                          <FileText aria-hidden="true" />
                          {c.documentName}, page {c.pageNumber}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
            {busy && (
              <p role="status" className="st-busy">
                <span className="st-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {writing ? "Writing your file…" : "Looking…"}
              </p>
            )}
            {error && (
              <p role="alert" className="ad-inline-error">
                {error}
              </p>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(input);
            }}
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={1500}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(input);
                }
              }}
              placeholder={caseId ? "Ask a question or ask for a file" : "Ask Steve a question"}
              aria-label="Ask Steve a question"
              className="lot-input"
            />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send">
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
          <footer>
            {role === "client" && onHireAttorney && (
              <button type="button" onClick={onHireAttorney}>
                Hire an attorney
              </button>
            )}
            {onOpenMessages && (
              <button type="button" onClick={onOpenMessages}>
                {role === "client" ? "Message my legal team" : "Messages"}
              </button>
            )}
            <button type="button" onClick={openContact}>
              <LifeBuoy aria-hidden="true" />
              Talk to a person
            </button>
          </footer>
        </section>
      )}
    </div>,
    document.body
  );
}

function toLine(m: MatterChatMessage): Line {
  return {
    id: m.id,
    from: m.role === "user" ? "me" : "steve",
    text: m.content,
    citations: m.citations,
    attachments: m.attachments,
  };
}

const FORMAT_NAME = {
  pdf: "PDF",
  docx: "Word document",
  txt: "Text file",
  csv: "Spreadsheet",
  ics: "Calendar file",
} as const;

/** A file in the conversation, to open or to keep. */
function SentFile({
  matterId,
  file,
  onOpenFile,
}: {
  matterId: string;
  file: ChatAttachment;
  onOpenFile?: (documentId: string) => void;
}) {
  const href = file.documentId
    ? `/api/matters/${matterId}/documents/${file.documentId}`
    : `/api/matters/${matterId}/chat/files/${file.id}`;
  const Icon = file.format === "csv" ? FileSpreadsheet : file.format === "ics" ? CalendarDays : FileText;
  const about = (
    <>
      <Icon aria-hidden="true" />
      <span>
        <strong>{file.name}</strong>
        <small>
          {file.format ? FORMAT_NAME[file.format] : "From this case"}
          {file.draft && ", draft for attorney review"}
        </small>
      </span>
    </>
  );
  return (
    <div className="st-file">
      {file.documentId && onOpenFile ? (
        <button type="button" onClick={() => onOpenFile(file.documentId!)}>
          {about}
        </button>
      ) : file.format === "pdf" ? (
        <a href={`${href}?inline=1`} target="_blank" rel="noreferrer">
          {about}
        </a>
      ) : (
        <a href={href} download={file.name}>
          {about}
        </a>
      )}
      <a href={href} download={file.name} aria-label={`Download ${file.name}`} title="Download">
        <Download aria-hidden="true" />
      </a>
    </div>
  );
}

/* ---------- One question at a time ---------- */

function QuestionCard({
  matterId,
  guidance,
  question,
  onSaved,
  onSkip,
  onPause,
  onUpload,
}: {
  matterId: string;
  guidance: SteveGuidance;
  question: SteveQuestion | null;
  onSaved: (data: { guidance: SteveGuidance; workspace?: MatterWorkspace }) => void;
  onSkip: () => void;
  onPause: (paused: boolean) => void;
  onUpload: () => void;
}) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The saved answer, shown until the person chooses to go on. */
  const [saved, setSaved] = useState<{ guidance: SteveGuidance; workspace?: MatterWorkspace } | null>(null);
  const startedAt = useRef(Date.now());

  async function save(response: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: question!.key,
          response,
          durationMs: Date.now() - startedAt.current,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        guidance?: SteveGuidance;
        workspace?: MatterWorkspace;
        error?: string;
      };
      if (res.ok && data.guidance) setSaved({ guidance: data.guidance, workspace: data.workspace });
      else setError(data.error || "Your answer wasn't saved. Please try again.");
    } catch {
      setError("Your answer wasn't saved. Check your connection and try again.");
    }
    setBusy(false);
  }

  if (guidance.paused) {
    return (
      <div className="st-question">
        <p>
          Questions are paused. {guidance.remaining === 1 ? "1 is" : `${guidance.remaining} are`}{" "}
          left whenever you are ready.
        </p>
        <button type="button" onClick={() => onPause(false)} className="lot-btn lot-btn-primary">
          <Play className="h-4 w-4" aria-hidden="true" />
          Continue
        </button>
      </div>
    );
  }
  if (saved) {
    const next = saved.guidance.question;
    return (
      <div className="st-question" role="status">
        <p>
          <strong>Saved.</strong> Your legal team can read your answer. It is marked as what you told
          us until a document backs it up.
        </p>
        <button type="button" onClick={() => onSaved(saved)} className="lot-btn lot-btn-primary">
          {next ? "Next question" : "Done"}
        </button>
      </div>
    );
  }
  if (!question) {
    return (
      <div className="st-question">
        <p>You have answered everything I need for now. Thank you.</p>
      </div>
    );
  }
  return (
    <form
      className="st-question"
      onSubmit={(e) => {
        e.preventDefault();
        void save(answer);
      }}
    >
      <p className="st-progress">
        {guidance.remaining === 1 ? "Last question" : `${guidance.remaining} questions left`}
      </p>
      <h3>{question.question}</h3>
      <p>{question.why}</p>
      {question.kind === "upload" && (
        <div className="st-row">
          <button type="button" onClick={onUpload} className="lot-btn lot-btn-primary">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload a file
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save("I don't have this.")}
            className="lot-btn lot-btn-ghost"
          >
            I don&apos;t have this
          </button>
        </div>
      )}
      <textarea
        rows={3}
        value={answer}
        maxLength={8000}
        onChange={(e) => setAnswer(e.target.value)}
        aria-label="Your answer"
        placeholder={question.kind === "upload" ? "Or tell me about it here" : "Your answer"}
        className="lot-input"
      />
      <small>I save your words exactly as you write them, with the date. Only people on your case can read them.</small>
      {error && (
        <p role="alert" className="ad-inline-error">
          {error}
        </p>
      )}
      <div className="st-row">
        <button type="submit" disabled={busy || !answer.trim()} className="lot-btn lot-btn-primary">
          {busy ? "Saving…" : "Save answer"}
        </button>
        <button type="button" disabled={busy} onClick={onSkip} className="cp-link">
          Skip for now
        </button>
        <button type="button" disabled={busy} onClick={() => onPause(true)} className="cp-link">
          <Pause className="h-4 w-4" aria-hidden="true" />
          Pause
        </button>
      </div>
    </form>
  );
}

/* ---------- Urgent ---------- */

function UrgentDialog({
  notices,
  onFollow,
  onAcknowledge,
}: {
  notices: SteveNotice[];
  onFollow: (notice: SteveNotice) => void;
  onAcknowledge: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="st-urgent-title"
      className="lot-modal ad-dialog st-urgent"
      data-testid="steve-urgent"
      onCancel={(e) => {
        e.preventDefault();
        onAcknowledge();
      }}
    >
      <Leaves like="dialog" />
      <div className="ad-dialog-body">
        <div className="st-urgent-head">
          <SteveAvatar size={84} mood="alert" siren />
          <h2 id="st-urgent-title">
            Before you continue, there are urgent items that need your attention.
          </h2>
        </div>
        <ul>
          {notices.map((n) => (
            <li key={noticeId(n)}>
              <div>
                <strong>{n.text}</strong>
                <span>
                  {n.caseTitle}
                  {n.dueDate && `, ${formatDay(n.dueDate, { alwaysYear: true })}`}
                </span>
              </div>
              <button type="button" onClick={() => onFollow(n)} className="lot-btn lot-btn-primary at-btn">
                {n.action.label}
              </button>
            </li>
          ))}
        </ul>
        <div className="ad-dialog-actions">
          <button type="button" onClick={onAcknowledge} className="lot-btn lot-btn-ghost at-btn">
            I&apos;ve seen this
          </button>
        </div>
      </div>
    </dialog>
  );
}
