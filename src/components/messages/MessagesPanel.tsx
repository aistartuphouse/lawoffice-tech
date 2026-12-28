"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  Loader2,
  Paperclip,
  Send,
  UserRound,
  X,
} from "lucide-react";
import { EmptyArt } from "@/components/ui/Brand";
import { Leaves } from "@/components/ui/Leaves";
import type { CaseAlert } from "@/lib/attorney/alerts";
import type { InboxThread } from "@/lib/domain/case-activity";
import type { CaseMessage, ShareRequest, UserAccount } from "@/lib/domain/types";
import { ROLE_LABEL } from "@/lib/admin/directory";

export interface Inbox {
  threads: InboxThread[];
  unread: number;
  shareRequests: ShareRequest[];
}

/** Keeps the unread count in the header current. */
export function useInbox() {
  const [inbox, setInbox] = useState<Inbox>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      setInbox((await res.json()) as Inbox);
      setFailed(false);
    } catch (err) {
      console.error("[messages] inbox:", err);
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void reload();
    const timer = setInterval(() => {
      if (!document.hidden) void reload();
    }, 45_000);
    return () => clearInterval(timer);
  }, [reload]);
  return { inbox, failed, reload };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

interface MessagesPanelProps {
  user: UserAccount;
  inbox?: Inbox;
  inboxFailed: boolean;
  onInboxChanged: () => Promise<void>;
  /** Opens straight into this case's conversation. */
  openCase?: { id: string; title: string; files: Array<{ id: string; name: string }> };
  onOpenFile: (matterId: string, docId: string) => void;
  /** What needs attention across the reader's cases. */
  alerts?: CaseAlert[];
  seenAlerts?: string[];
  onAlertsSeen?: () => void;
  onOpenCase: (matterId: string) => void;
  onOpenAlert: (alert: CaseAlert) => void;
  onClose: () => void;
}

/** Messages between people. Steve never writes here. */
export function MessagesPanel({
  user,
  inbox,
  inboxFailed,
  onInboxChanged,
  openCase,
  onOpenFile,
  alerts = [],
  seenAlerts,
  onAlertsSeen,
  onOpenCase,
  onOpenAlert,
  onClose,
}: MessagesPanelProps) {
  const [thread, setThread] = useState<{ id: string; title: string } | undefined>(openCase);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="ms-title"
      className="ms-panel"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Leaves like="side" />
      <div className="ms-body">
        <header className="ms-head">
          {thread && (
            <button
              type="button"
              onClick={() => {
                setThread(undefined);
                void onInboxChanged();
              }}
              className="cp-icon-btn"
              aria-label="All messages"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <h2 id="ms-title">{thread ? thread.title : "Messages"}</h2>
          {thread && thread.id !== openCase?.id && (
            <button type="button" onClick={() => onOpenCase(thread.id)} className="cp-link">
              Open case
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close messages" className="cp-icon-btn">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        {thread ? (
          <Conversation
            key={thread.id}
            user={user}
            matterId={thread.id}
            files={openCase?.id === thread.id ? openCase.files : []}
            onRead={onInboxChanged}
            onOpenFile={(docId) => onOpenFile(thread.id, docId)}
          />
        ) : (
          <div className="ms-inbox">
            {alerts.length > 0 && (
              <AlertList
                alerts={alerts}
                seen={seenAlerts}
                onSeen={onAlertsSeen}
                onOpen={onOpenAlert}
              />
            )}
            {!inbox ? (
              <div className="ms-state">
                {inboxFailed ? (
                  <>
                    <p role="alert">We couldn&apos;t load your messages.</p>
                    <button type="button" onClick={() => void onInboxChanged()} className="lot-btn lot-btn-ghost">
                      Try again
                    </button>
                  </>
                ) : (
                  <p role="status">Loading messages…</p>
                )}
              </div>
            ) : inbox.threads.length === 0 ? (
              <div className="ms-state">
                <EmptyArt name="messages" />
                <p>
                  <strong>No messages yet.</strong>
                </p>
                <p>Conversations appear here once you are part of a case.</p>
              </div>
            ) : (
              <ul className="ms-threads">
                {inbox.threads.map((t) => (
                  <li key={t.matterId}>
                    <button
                      type="button"
                      onClick={() => setThread({ id: t.matterId, title: t.caseTitle })}
                      className={t.unread ? "unread" : undefined}
                    >
                      <span>
                        <strong>{t.caseTitle}</strong>
                        {t.lastMessage && (
                          <time dateTime={t.lastMessage.createdAt}>{when(t.lastMessage.createdAt)}</time>
                        )}
                      </span>
                      <span>
                        <span className="ms-preview">
                          {t.lastMessage
                            ? `${t.lastMessage.senderName}: ${t.lastMessage.body}`
                            : "No messages yet"}
                        </span>
                        {t.unread > 0 && (
                          <span className="cp-unread" aria-label={`${t.unread} unread`}>
                            {t.unread}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}

const ALERTS_SHOWN = 5;

function AlertList({
  alerts,
  seen,
  onSeen,
  onOpen,
}: {
  alerts: CaseAlert[];
  seen?: string[];
  onSeen?: () => void;
  onOpen: (alert: CaseAlert) => void;
}) {
  // What was new when the panel opened stays marked while it is being read.
  const [seenBefore] = useState(() => new Set(seen));
  const [all, setAll] = useState(false);
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  useEffect(() => onSeenRef.current?.(), []);

  return (
    <section aria-labelledby="ms-alerts-title" className="ms-alerts">
      <h3 id="ms-alerts-title">Alerts</h3>
      <ul>
        {(all ? alerts : alerts.slice(0, ALERTS_SHOWN)).map((a) => {
          const Icon = a.level === "standard" ? UserRound : AlertTriangle;
          const isNew = !seenBefore.has(a.id);
          return (
            <li key={a.id}>
              <button type="button" onClick={() => onOpen(a)} className={`${a.level}${isNew ? " unread" : ""}`}>
                <Icon aria-hidden="true" />
                <span>
                  <strong>
                    {isNew && <span className="sr-only">New: </span>}
                    {a.title}
                  </strong>
                  <span>{a.caseTitle}</span>
                  <small>{a.detail}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {alerts.length > ALERTS_SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="cp-link">
          {all ? "Show fewer" : `Show all ${alerts.length} alerts`}
        </button>
      )}
      <h3>Conversations</h3>
    </section>
  );
}

function Conversation({
  user,
  matterId,
  files,
  onRead,
  onOpenFile,
}: {
  user: UserAccount;
  matterId: string;
  files: Array<{ id: string; name: string }>;
  onRead: () => Promise<void>;
  onOpenFile: (docId: string) => void;
}) {
  const [messages, setMessages] = useState<CaseMessage[]>();
  const [text, setText] = useState("");
  const [attached, setAttached] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/matters/${matterId}/messages?read=1`, { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const next = ((await res.json()) as { messages: CaseMessage[] }).messages;
      setMessages((prev) => (prev?.length === next.length ? prev : next));
      setError(null);
      return true;
    } catch (err) {
      console.error("[messages] conversation:", err);
      setError("We couldn't load this conversation.");
      return false;
    }
  }, [matterId]);

  useEffect(() => {
    void load().then((ok) => {
      if (ok) void onReadRef.current();
    });
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  // Newer browsers return a promise here, which must not become the cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || (!text.trim() && attached.length === 0)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/matters/${matterId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text, attachmentIds: attached }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: CaseMessage[];
        error?: string;
      };
      if (!res.ok || !data.messages) {
        setError(data.error || "Your message wasn't sent. Please try again.");
      } else {
        setMessages(data.messages);
        setText("");
        setAttached([]);
      }
    } catch {
      setError("Your message wasn't sent. Check your connection and try again.");
    }
    setBusy(false);
  }

  const fileName = (id: string) => files.find((f) => f.id === id)?.name ?? "Attached file";

  return (
    <>
      <div className="ms-log" aria-live="polite">
        {!messages && !error && <p role="status">Loading conversation…</p>}
        {messages?.length === 0 && (
          <div className="ms-none">
            <EmptyArt name="messages" />
            <p>
              <strong>No messages yet.</strong>
            </p>
            <p>
              {user.role === "client"
                ? "Write to your legal team here. For quick questions about your files, ask Steve."
                : "Write to the client on this case. They see it in Messages."}
            </p>
          </div>
        )}
        {messages?.map((m) => {
          const mine = m.senderUserId === user.id;
          return (
            <article key={m.id} className={mine ? "mine" : undefined}>
              <header>
                <strong>{mine ? "You" : m.senderName}</strong>
                {!mine && <span>{ROLE_LABEL[m.senderRole]}</span>}
                <time dateTime={m.createdAt}>{when(m.createdAt)}</time>
              </header>
              {m.body && <p>{m.body}</p>}
              {m.attachments.map((a) => (
                <button key={a.id} type="button" onClick={() => onOpenFile(a.id)} className="ms-file">
                  <FileText aria-hidden="true" />
                  {a.filename}
                </button>
              ))}
            </article>
          );
        })}
        <div ref={endRef} />
      </div>
      <form onSubmit={send} className="ms-compose">
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        {attached.length > 0 && (
          <ul className="ms-attached">
            {attached.map((id) => (
              <li key={id}>
                <span>{fileName(id)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${fileName(id)}`}
                  onClick={() => setAttached((a) => a.filter((x) => x !== id))}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e);
          }}
          rows={3}
          maxLength={8000}
          aria-label="Message"
          placeholder="Write a message"
          className="lot-input"
        />
        <div>
          {files.length > 0 && (
            <label className="ms-attach">
              <Paperclip aria-hidden="true" />
              <span className="sr-only">Attach a file from this case</span>
              <select
                value=""
                onChange={(e) =>
                  setAttached((a) => (a.includes(e.target.value) ? a : [...a, e.target.value]))
                }
              >
                <option value="" disabled>
                  Attach a file from this case
                </option>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="submit"
            disabled={busy || (!text.trim() && attached.length === 0)}
            className="lot-btn lot-btn-primary at-btn"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            Send
          </button>
        </div>
      </form>
    </>
  );
}
