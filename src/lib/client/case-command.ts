import type { SourceQuoteAnchor } from "@/lib/domain/types";

/** Something Steve, a message or a notification asks the open case to show. */
export type CaseCommand = { id: number } & (
  | { kind: "evidence"; anchor: SourceQuoteAnchor }
  | { kind: "document"; docId: string }
  | { kind: "timeline"; refId?: string }
  | { kind: "upload"; refId?: string }
  | { kind: "review"; refId?: string }
  | { kind: "sharing" }
  | { kind: "drafting" }
  | { kind: "facts" }
);

type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;
export type NewCaseCommand = WithoutId<CaseCommand>;
