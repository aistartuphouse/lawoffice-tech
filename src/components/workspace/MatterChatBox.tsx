"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  Bot,
  ChevronUp,
  FileSearch,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  ChatDefaultState,
  MatterChatMessage,
  SourceQuoteAnchor,
} from "@/lib/domain/types";

interface MatterChatBoxProps {
  matterId: string;
  matterTitle: string;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  embedded?: boolean;
  defaultChatState?: ChatDefaultState;
  /** Gives the assistant a name and face (client portal). */
  persona?: { name: string; role: string; avatarSrc: string };
  /** Shortcuts to case sections, shown above the message box. */
  contextLinks?: Array<{ label: string; onSelect: () => void }>;
}

const CLIENT_STARTER_PROMPTS = [
  "What should I do next?",
  "What are my upcoming deadlines?",
  "What evidence or records are missing?",
  "Summarize my case in plain language.",
];

const STARTER_PROMPTS = [
  "What are my upcoming deadlines?",
  "What legal steps should I take next?",
  "What red flags or missing proof were found?",
  "Summarize the amounts and contract terms.",
];

function renderFormattedText(text: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={i} className={i > 0 ? "mt-1" : ""}>
        {parts.map((part, j) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={j} className="font-semibold text-white">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <React.Fragment key={j}>{part}</React.Fragment>
          )
        )}
      </p>
    );
  });
}

export function MatterChatBox({
  matterId,
  matterTitle,
  onInspectAnchor,
  embedded = false,
  defaultChatState = "closed",
  persona,
  contextLinks,
}: MatterChatBoxProps) {
  const [open, setOpen] = useState(
    embedded ? true : defaultChatState !== "closed"
  );
  const [closing, setClosing] = useState(false);
  /** Docked to just its title bar, keeping the conversation and any draft. */
  const [minimized, setMinimized] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [expanded, setExpanded] = useState(
    !embedded && defaultChatState === "expanded"
  );

  useEffect(() => {
    if (embedded) return;
    setOpen(defaultChatState !== "closed");
    setExpanded(defaultChatState === "expanded");
  }, [embedded, defaultChatState]);
  const [mounted, setMounted] = useState(false);
  const [bottomOffset, setBottomOffset] = useState(20);
  const [messages, setMessages] = useState<MatterChatMessage[]>([]);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  function handleOpenChat() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setHasInteracted(true);
    setClosing(false);
    setMinimized(false);
    setOpen(true);
  }

  function handleCloseChat() {
    if (closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
      setClosing(false);
    }, 380);
  }

  // Keep the floating button and chat drawer cleanly above the footer when scrolled to bottom
  useEffect(() => {
    if (embedded) return;
    let rafId = 0;

    const updateOffset = () => {
      rafId = 0;
      const footer = document.querySelector("footer.lot-footer");
      if (!footer) {
        setBottomOffset(20);
        return;
      }
      const rect = footer.getBoundingClientRect();
      const overlap = Math.max(0, window.innerHeight - rect.top);
      setBottomOffset(overlap > 0 ? Math.round(overlap + 16) : 20);
    };

    const scheduleUpdate = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateOffset);
    };

    updateOffset();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(document.body);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      observer.disconnect();
    };
  }, [embedded, mounted]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Move focus into the chat only when the person opened it themselves.
  useEffect(() => {
    if (persona && !embedded && open && !minimized && hasInteracted) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [persona, embedded, open, minimized, hasInteracted]);

  useEffect(() => {
    setMessages([]);
    setError(null);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
  }, [matterId]);

  useEffect(() => {
    if (!open && !embedded) return;
    let cancelled = false;
    setLoadingHistory(true);
    fetch(`/api/matters/${matterId}/chat`, { cache: "no-store" })
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (!cancelled && ok && Array.isArray(d.messages)) {
          setMessages(d.messages);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load chat history.");
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [matterId, open, embedded]);

  useEffect(() => {
    if (persona) {
      // Scroll the conversation only; scrollIntoView would move the page too.
      const list = endRef.current?.parentElement;
      if (messages.length > 0) list?.scrollTo({ top: list.scrollHeight });
      return;
    }
    if (open || embedded) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, embedded, sending, persona]);

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    if (!textOverride) setInput("");

    try {
      const res = await fetch(`/api/matters/${matterId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Unable to get a response right now.");
        if (!textOverride) setInput(text);
        return;
      }
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch {
      setError("Could not reach the case assistant. Please try again.");
      if (!textOverride) setInput(text);
    } finally {
      setSending(false);
    }
  }

  async function clearChat() {
    setError(null);
    const res = await fetch(`/api/matters/${matterId}/chat`, {
      method: "DELETE",
    });
    if (res.ok) setMessages([]);
  }

  if (!embedded && !open) {
    const triggerBtn = persona ? (
      <button
        type="button"
        onClick={handleOpenChat}
        autoFocus={hasInteracted}
        data-testid="open-case-chat"
        style={{ bottom: `${bottomOffset}px` }}
        className={`cp-steve-pill${hasInteracted ? " lot-chat-pill-in" : ""}`}
      >
        <Image src={persona.avatarSrc} alt="" width={56} height={56} />
        <span>Ask {persona.name}</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleOpenChat}
        data-testid="open-case-chat"
        style={{ bottom: `${bottomOffset}px` }}
        className={`lot-btn lot-btn-primary fixed right-5 z-50 rounded-full px-4 py-2.5 shadow-xl${
          hasInteracted ? " lot-chat-pill-in" : ""
        }`}
      >
        <MessageSquare className="h-3.5 w-3.5" />
        <span>Ask Case Bot</span>
      </button>
    );
    return mounted ? createPortal(triggerBtn, document.body) : null;
  }

  const chatPanel = (
    <section
      aria-label={
        persona ? `Chat with ${persona.name}, AI case assistant` : "Case assistant chat"
      }
      data-testid="case-chat-panel"
      onKeyDown={
        persona && !embedded
          ? (e) => {
              if (e.key === "Escape") handleCloseChat();
            }
          : undefined
      }
      style={
        embedded
          ? undefined
          : {
              bottom: `${bottomOffset}px`,
              maxHeight: `calc(100vh - ${bottomOffset + 24}px)`,
            }
      }
      className={
        embedded
          ? `${persona ? "cp-chat " : ""}lot-panel flex h-[calc(100vh-14rem)] min-h-[520px] w-full flex-col overflow-hidden`
          : `${
              closing ? "lot-chat-bubble-close" : "lot-chat-bubble-open"
            } lot-panel fixed right-4 z-50 flex flex-col overflow-hidden border-[rgba(130,170,255,0.28)] shadow-2xl transition-[width,height] duration-300 ease-out ${
              persona
                ? `cp-chat cp-steve${minimized ? " minimized" : expanded ? " expanded" : ""}`
                : expanded
                ? "h-[min(640px,calc(100vh-2rem))] w-[min(580px,calc(100vw-2rem))]"
                : "h-[min(500px,calc(100vh-2rem))] w-[min(400px,calc(100vw-2rem))]"
            }`
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-sky-400/20 bg-[#081C38] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {persona ? (
            <Image
              src={persona.avatarSrc}
              alt=""
              width={44}
              height={44}
              className="shrink-0"
            />
          ) : (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#087CFF]/25 text-[#00A8FF]">
              <Bot className="h-4 w-4" />
            </div>
          )}
          {persona ? (
            <div className="cp-steve-name">
              <h3>{persona.name}</h3>
              <p>{persona.role}</p>
            </div>
          ) : (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-xs font-bold text-white">
                Case Assistant Bot
              </h3>
              <span className="shrink-0 rounded border border-sky-400/30 bg-[#061329] px-1.5 py-0.5 font-mono-code text-[9px] uppercase tracking-wider text-[#00A8FF]">
                AI, not a lawyer
              </span>
            </div>
            <p className="truncate text-[10px] text-[#93A6C7]">{matterTitle}</p>
          </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 && !minimized && (
            <button
              type="button"
              onClick={() => void clearChat()}
              title="Clear conversation"
              aria-label="Clear chat"
              className="rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          {!embedded && (
            <>
              {!minimized && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? "Compact chat window" : "Expand chat window"}
                aria-label={expanded ? "Compact chat window" : "Expand chat window"}
                className="cp-steve-expand rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-white"
              >
                {expanded ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
              )}
              {persona && (
                <button
                  type="button"
                  onClick={() => setMinimized((v) => !v)}
                  aria-expanded={!minimized}
                  title={minimized ? "Restore chat" : "Minimize chat"}
                  aria-label={minimized ? "Restore chat" : "Minimize chat"}
                  className="rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-white"
                >
                  {minimized ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleCloseChat}
                title="Close chat"
                aria-label="Close chat"
                className="rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 space-y-3 overflow-y-auto bg-[#02050B]/70 p-3.5 text-xs">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-8 text-[#93A6C7]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#00A8FF]" />
            Loading conversation...
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-sky-400/20 bg-[#061329] p-3 text-slate-200">
              <p className="flex items-center gap-1.5 font-semibold text-[#00A8FF]">
                <Sparkles className="h-3.5 w-3.5" />
                {persona
                  ? `Hi, I'm ${persona.name}. Ask me about your case.`
                  : "Ask anything about your case files"}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#93A6C7]">
                {persona
                  ? "I can explain your deadlines, next steps and documents, and show you the page I found an answer on. I'm not a lawyer, so check important decisions with your legal team."
                  : "I can explain deadlines, recommended next legal steps, contract clauses, amounts, and cite exact pages in your uploaded documents."}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
                Quick questions
              </p>
              {(persona ? CLIENT_STARTER_PROMPTS : STARTER_PROMPTS).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="block w-full rounded-lg border border-sky-400/20 bg-[#081C38]/75 px-3 py-2 text-left text-[11px] text-slate-200 hover:border-[#00A8FF] hover:text-white"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const isUser = m.role === "user";
            return (
              <div
                key={m.id}
                className={`ja-fade-in flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2 leading-relaxed ${
                    isUser
                      ? "bg-[#087CFF] text-white"
                      : "border border-sky-400/20 bg-[#061329] text-slate-200"
                  }`}
                >
                  <div className="ja-wrap">{renderFormattedText(m.content)}</div>
                  {m.citations && m.citations.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1 border-t border-sky-400/15 pt-1.5">
                      {m.citations.map((c, idx) => (
                        <button
                          key={`${c.documentId}-${c.pageNumber}-${idx}`}
                          type="button"
                          onClick={() => onInspectAnchor(c)}
                          className="inline-flex items-center gap-1 rounded border border-sky-400/30 bg-[#081C38] px-1.5 py-0.5 text-[10px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
                        >
                          <FileSearch className="h-2.5 w-2.5" />
                          {c.documentName} · p.{c.pageNumber}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-center gap-2 text-[11px] text-[#00A8FF]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Checking case records...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="border-t border-rose-500/30 bg-rose-950/60 px-3 py-1.5 text-[11px] text-rose-200"
        >
          {error}
        </div>
      )}

      {contextLinks && contextLinks.length > 0 && (
        <div className="cp-steve-links">
          <span>Go to</span>
          {contextLinks.map((link) => (
            <button key={link.label} type="button" onClick={link.onSelect}>
              {link.label}
            </button>
          ))}
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-end gap-2 border-t border-sky-400/20 bg-[#061329] p-2.5"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={
            persona
              ? `Ask ${persona.name} about your case...`
              : "Ask about deadlines, clauses, amounts..."
          }
          aria-label={persona ? `Message ${persona.name}` : "Message case assistant"}
          className="max-h-24 min-h-[34px] flex-1 resize-none rounded-lg border border-sky-400/25 bg-[#02050B] px-2.5 py-1.5 text-xs text-white placeholder-[#93A6C7]/55 focus:border-[#00A8FF] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-[#087CFF] text-white hover:bg-[#00A8FF] disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </section>
  );

  if (embedded) return chatPanel;
  return mounted ? createPortal(chatPanel, document.body) : null;
}
