"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  FileSearch,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { MatterChatMessage, SourceQuoteAnchor } from "@/lib/domain/types";

interface MatterChatBoxProps {
  matterId: string;
  matterTitle: string;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
}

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
}: MatterChatBoxProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<MatterChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([]);
    setError(null);
  }, [matterId]);

  useEffect(() => {
    if (!open) return;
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
  }, [matterId, open]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, sending]);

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

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-testid="open-case-chat"
        className="ja-btn fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-[#00A8FF]/50 bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-4 py-2.5 text-xs font-semibold text-white shadow-2xl shadow-[#087CFF]/35 hover:brightness-110"
      >
        <MessageSquare className="h-4 w-4" />
        <span>Ask Case Bot</span>
      </button>
    );
  }

  return (
    <section
      aria-label="Case assistant chat"
      data-testid="case-chat-panel"
      className={`ja-modal-in fixed bottom-4 right-4 z-40 flex flex-col overflow-hidden rounded-2xl border border-[#00A8FF]/40 bg-[#061329] shadow-2xl transition-all duration-200 ${
        expanded
          ? "h-[min(640px,calc(100vh-2rem))] w-[min(580px,calc(100vw-2rem))]"
          : "h-[min(500px,calc(100vh-2rem))] w-[min(400px,calc(100vw-2rem))]"
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-sky-400/20 bg-[#081C38] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#087CFF]/25 text-[#00A8FF]">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-xs font-bold text-white">
              Case Assistant Bot
            </h3>
            <p className="truncate text-[10px] text-[#93A6C7]">{matterTitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 && (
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
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Compact chat window" : "Expand chat window"}
            aria-label={expanded ? "Compact chat window" : "Expand chat window"}
            className="rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-white"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            title="Close chat"
            aria-label="Close chat"
            className="rounded p-1.5 text-[#93A6C7] hover:bg-[#061329] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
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
                Ask anything about your case files
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#93A6C7]">
                I can explain deadlines, recommended next legal steps, contract clauses, amounts, and cite exact pages in your uploaded documents.
              </p>
            </div>
            <div className="space-y-1.5">
              <p className="font-mono-code text-[10px] uppercase tracking-wider text-[#93A6C7]">
                Quick questions
              </p>
              {STARTER_PROMPTS.map((q) => (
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

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="flex items-end gap-2 border-t border-sky-400/20 bg-[#061329] p-2.5"
      >
        <textarea
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="Ask about deadlines, clauses, amounts..."
          aria-label="Message case assistant"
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
}
