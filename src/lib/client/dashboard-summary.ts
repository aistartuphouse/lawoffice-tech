import type { MatterQueueItem } from "@/lib/domain/types";

/** Pinned cases first, in the order they were pinned. The rest keep their order. */
export function pinnedFirst(queue: MatterQueueItem[], pinned: string[]): MatterQueueItem[] {
  const place = (item: MatterQueueItem) => {
    const at = pinned.indexOf(item.matter.id);
    return at === -1 ? pinned.length : at;
  };
  return [...queue].sort((a, b) => place(a) - place(b));
}
