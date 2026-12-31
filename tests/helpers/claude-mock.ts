import type http from "node:http";

/** What Claude streams back for one answer. */
export function claudeEvents(text: string, stopReason = "end_turn"): string {
  const events: Array<Record<string, unknown>> = [
    {
      type: "message_start",
      message: {
        id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", content: [],
        stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: "message_stop" },
  ];
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
}

export function sendClaude(res: http.ServerResponse, answer: unknown) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(claudeEvents(JSON.stringify(answer)));
}

type Block = { type?: string; text?: string; source?: { media_type?: string } };

/** The words of a request to Claude, and whether a PDF came with it. */
export function readClaudeRequest(raw: string): { prompt: string; hasPdf: boolean } {
  const content = JSON.parse(raw || "{}")?.messages?.[0]?.content as string | Block[] | undefined;
  if (!Array.isArray(content)) return { prompt: String(content ?? ""), hasPdf: false };
  return {
    prompt: content.map((b) => b.text ?? "").join("\n"),
    hasPdf: content.some((b) => b.type === "document" && b.source?.media_type === "application/pdf"),
  };
}
