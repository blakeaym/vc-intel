import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { notifications, notificationSettings, users } from "../src/db/schema";
import { decide, deliver, detect, inQuietHours, priority, retryFailed, type Channel, type DetectInput } from "../src/lib/alerts";
import { reset, testDb } from "./helpers";

const d = testDb();
beforeEach(() => reset(d));

const strong = { urgency: 0.9, novelty: 0.9, impact: 0.9, evidence: 0.85, relevance: 0.9 };
const ev = (over: Partial<DetectInput> = {}): DetectInput => ({
  dedupeKey: "qec:below-threshold:d9",
  category: "technical_milestone",
  title: "Distance-9 logical memory below threshold",
  whatHappened: "A preprint reports logical error falling from d=7 to d=9.",
  whyItMatters: "Supports the error-suppression thesis.",
  whatIsNew: "First d=9 report.",
  independentOrigins: 1,
  caveat: "Single group, not yet replicated.",
  scores: strong,
  documentIds: [],
  ...over,
});

const settings = { quietStart: "22:00", quietEnd: "07:00", dailyBudget: 2, threshold: 0.7, timezone: "America/New_York" };
const noonNY = new Date("2026-11-28T17:00:00Z"); // 12:00 in New York
const lateNY = new Date("2026-11-29T04:00:00Z"); // 23:00 in New York

function fakeChannel(fail = false): Channel & { sent: number } {
  const c = {
    name: "fake",
    sent: 0,
    async send() {
      if (fail) throw new Error("channel down");
      c.sent++;
    },
  };
  return c;
}

async function owner() {
  const [u] = await d.insert(users).values({ displayName: "Owner" }).returning();
  await d.insert(notificationSettings).values({ ownerId: u!.id, channel: "pushover", enabled: true });
  return u!;
}

describe("alert detection", () => {
  it("merges repeated reports of one development into one event", async () => {
    const a = await detect(d, ev({ documentIds: ["00000000-0000-0000-0000-000000000001"] }));
    const b = await detect(d, ev({ documentIds: ["00000000-0000-0000-0000-000000000002"] }));
    expect(a.change).toBe("created");
    expect(b.change).toBe("merged");
    expect(b.event.id).toBe(a.event.id);
    expect(b.event.revision).toBe(1);
    expect(b.event.documentIds).toHaveLength(2);
  });

  it("bumps the revision for a retraction or a new independent origin", async () => {
    await detect(d, ev());
    const rep = await detect(d, ev({ independentOrigins: 2 }));
    expect(rep.change).toBe("revised");
    expect(rep.event.revision).toBe(2);
    const retr = await detect(d, ev({ independentOrigins: 2, status: "retracted" }));
    expect(retr.event.revision).toBe(3);
    expect(retr.event.status).toBe("retracted");
  });
});

describe("delivery policy", () => {
  it("handles quiet hours that wrap midnight in the owner's timezone", () => {
    expect(inQuietHours(noonNY, settings)).toBe(false);
    expect(inQuietHours(lateNY, settings)).toBe(true);
    expect(inQuietHours(new Date("2026-11-28T11:30:00Z"), settings)).toBe(true); // 06:30 NY
  });

  it("does not let urgency alone carry weak evidence over the threshold", () => {
    expect(priority(strong)).toBeGreaterThan(0.7);
    expect(priority({ ...strong, urgency: 1, evidence: 0.1 })).toBeLessThan(0.7);
    expect(decide({ scores: { ...strong, evidence: 0.1 }, status: "open", revision: 1 }, settings, { now: noonNY, sentToday: 0, testMode: false }).action).toBe(
      "below_threshold",
    );
  });

  it("enforces the daily alert budget but always lets corrections through", () => {
    expect(decide({ scores: strong, status: "open", revision: 1 }, settings, { now: noonNY, sentToday: 2, testMode: false }).action).toBe("over_budget");
    expect(decide({ scores: strong, status: "retracted", revision: 2 }, settings, { now: noonNY, sentToday: 9, testMode: false }).action).toBe("send");
  });

  it("only logs in test mode", () => {
    expect(decide({ scores: strong, status: "open", revision: 1 }, settings, { now: noonNY, sentToday: 0, testMode: true }).action).toBe("test_logged");
  });
});

describe("delivery", () => {
  it("sends at most once per event revision, even if called repeatedly", async () => {
    const u = await owner();
    const ch = fakeChannel();
    const { event } = await detect(d, ev());
    const opts = { ownerId: u.id, timezone: "America/New_York", channel: ch, appOrigin: "https://app.test", now: noonNY, testMode: false };
    expect((await deliver(d, event.id, opts)).status).toBe("sent");
    expect((await deliver(d, event.id, opts)).status).toBe("already_handled");
    await detect(d, ev()); // merged duplicate report: no new revision, no new alert
    expect((await deliver(d, event.id, opts)).status).toBe("already_handled");
    expect(ch.sent).toBe(1);
    const [n] = await d.select().from(notifications);
    expect((n!.payload as { url: string }).url).toBe(`https://app.test/alerts/${event.id}`);
  });

  it("sends a follow-up when the event is retracted", async () => {
    const u = await owner();
    const ch = fakeChannel();
    const { event } = await detect(d, ev());
    const opts = { ownerId: u.id, timezone: "America/New_York", channel: ch, appOrigin: "https://app.test", now: noonNY, testMode: false };
    await deliver(d, event.id, opts);
    await detect(d, ev({ status: "retracted" }));
    const r = await deliver(d, event.id, opts);
    expect(r.status).toBe("sent");
    expect(ch.sent).toBe(2);
  });

  it("defaults to test mode when the owner has not enabled real delivery", async () => {
    const [u] = await d.insert(users).values({ displayName: "Owner" }).returning();
    const ch = fakeChannel();
    const { event } = await detect(d, ev());
    const r = await deliver(d, event.id, { ownerId: u!.id, timezone: "UTC", channel: ch, appOrigin: "https://app.test", now: noonNY });
    expect(r.status).toBe("test_logged");
    expect(ch.sent).toBe(0);
  });

  it("records channel failures, retries, and dead-letters after the cap", async () => {
    const u = await owner();
    const { event } = await detect(d, ev());
    const r = await deliver(d, event.id, { ownerId: u.id, timezone: "America/New_York", channel: fakeChannel(true), appOrigin: "https://a", now: noonNY, testMode: false });
    expect(r.status).toBe("failed");
    for (let i = 0; i < 4; i++) await retryFailed(d, fakeChannel(true), 5);
    const [n] = await d.select().from(notifications).where(eq(notifications.alertEventId, event.id));
    expect(n!.status).toBe("dead");
    expect(n!.attempts).toBe(5);
  });
});
