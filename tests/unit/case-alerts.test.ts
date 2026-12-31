import { describe, expect, it } from "vitest";
import type { SteveNotice } from "@/lib/assistant/guidance";
import { withNotices, type CaseAlert } from "@/lib/attorney/alerts";

const alert = (matterId: string, level: CaseAlert["level"], id = `${matterId}-${level}`) =>
  ({ id, level, title: id, detail: "", matterId, caseTitle: matterId }) as CaseAlert;
const notice = (matterId: string, key: string, extra: Partial<SteveNotice> = {}) =>
  ({ key, signature: "1", level: "important", text: key, matterId, caseTitle: matterId, ...extra }) as SteveNotice;

describe("alerts in Messages", () => {
  it("adds reviews and red flags, and keeps each case together with the most pressing first", () => {
    const all = withNotices(
      [alert("b", "standard"), alert("c", "urgent")],
      [notice("b", "flag", { tag: "Red flag" }), notice("c", "review"), notice("a", "review")]
    );
    expect(all.map((a) => `${a.matterId}:${a.title}`)).toEqual(["c:c-urgent", "c:To review", "a:To review", "b:Red flag", "b:b-standard"]);
    expect(all[1].notice?.key).toBe("review");
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
  });

  it("leaves out what is optional, already a conversation, or already an urgent alert", () => {
    const urgentDate = notice("a", "deadline:1", { level: "urgent" });
    const extra = [notice("a", "tip", { optional: true }), notice("a", "messages"), urgentDate];
    expect(withNotices([alert("a", "urgent")], extra)).toHaveLength(1);
    expect(withNotices([], extra).map((a) => a.title)).toEqual(["Date"]);
  });
});
