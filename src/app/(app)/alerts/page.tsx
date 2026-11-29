import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { priority } from "@/lib/alerts";
import { showDemo } from "@/lib/queries";
import { Ago, Button, DemoBadge, Empty, PageHeader, Panel, inputCls } from "@/components/ui";
import { saveNotificationSettings } from "../actions";

export const metadata = { title: "Notifications" };

export default async function Alerts() {
  const user = await requireUser();
  const demo = await showDemo();
  const d = db();
  const events = (await d.select().from(s.alertEvents).orderBy(desc(s.alertEvents.updatedAt)).limit(100)).filter((e) => demo || !e.isDemo);
  const history = await d.select().from(s.notifications).orderBy(desc(s.notifications.createdAt)).limit(50);
  const [st] = await d.select().from(s.notificationSettings).where(eq(s.notificationSettings.ownerId, user.id));
  const set = st ?? { channel: "none", enabled: false, quietStart: "22:00", quietEnd: "07:00", dailyBudget: 2, threshold: 0.7, digestTime: "07:30" };
  const mode = process.env.NOTIFY_MODE ?? "test";

  return (
    <>
      <PageHeader title="Notifications" subtitle="Events are detected continuously; delivery is a separate decision. Real delivery stays off until you approve a test send.">
        <span className={`rounded-sm border px-2 py-0.5 text-[11px] font-semibold uppercase ${set.enabled && mode === "live" ? "border-good/50 text-good" : "border-rule-2 text-ink-3"}`}>
          {set.enabled && mode === "live" ? `Live via ${set.channel}` : "Test mode: nothing is sent"}
        </span>
      </PageHeader>
      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Panel title="Alert events">
          {events.length === 0 ? (
            <Empty>No events yet.</Empty>
          ) : (
            <ul className="divide-y divide-rule">
              {events.map((e) => {
                const p = priority(e.scores);
                return (
                  <li key={e.id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`/alerts/${e.id}`} className="text-[13.5px] font-medium hover:underline">
                        {e.status !== "open" && <span className="mr-1 text-bad uppercase">{e.status}</span>}
                        {e.title}
                      </Link>
                      <span className={`num shrink-0 text-[11.5px] ${p >= set.threshold ? "text-ink" : "text-ink-3"}`}>{p.toFixed(2)}</span>
                    </div>
                    <p className="text-[12px] text-ink-2">{e.whatIsNew}</p>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11.5px] text-ink-3">
                      <span>{e.category.replace(/_/g, " ")}</span>
                      <span>{e.independentOrigins} independent origin{e.independentOrigins === 1 ? "" : "s"}</span>
                      <span>rev {e.revision}</span>
                      <Ago date={e.updatedAt} />
                      <DemoBadge show={e.isDemo} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <div className="space-y-5">
          <Panel title="Delivery settings">
            <form action={saveNotificationSettings} className="grid grid-cols-2 gap-2 text-[11px] text-ink-3">
              <label className="col-span-2">
                Channel
                <select name="channel" defaultValue={set.channel} className={inputCls}>
                  <option value="none">None</option>
                  <option value="pushover">Pushover (recommended for iPhone)</option>
                  <option value="webpush">Web push (Home Screen app on iOS)</option>
                  <option value="email">Email</option>
                </select>
              </label>
              <label>Quiet from<input name="quietStart" type="time" defaultValue={set.quietStart} className={inputCls} /></label>
              <label>Quiet until<input name="quietEnd" type="time" defaultValue={set.quietEnd} className={inputCls} /></label>
              <label>Immediate alerts per day<input name="dailyBudget" type="number" min={0} max={20} defaultValue={set.dailyBudget} className={inputCls} /></label>
              <label>Sensitivity threshold<input name="threshold" type="number" min={0.3} max={1} step={0.05} defaultValue={set.threshold} className={inputCls} /></label>
              <label className="col-span-2">Daily digest at<input name="digestTime" type="time" defaultValue={set.digestTime} className={inputCls} /></label>
              <div className="col-span-2 mt-1"><Button kind="primary">Save settings</Button></div>
              <p className="col-span-2 text-[11px]">Times are in your timezone ({user.timezone}). Saving never enables real delivery; that needs an approved test send.</p>
            </form>
          </Panel>
          <Panel title="Delivery history">
            {history.length === 0 ? (
              <Empty>Nothing delivered or logged yet.</Empty>
            ) : (
              <ul className="divide-y divide-rule text-[12px]">
                {history.map((n) => (
                  <li key={n.id} className="py-1.5">
                    <span className="font-semibold">{n.status.replace(/_/g, " ")}</span> · {n.kind} · {n.channel} <Ago date={n.createdAt} />
                    {n.reason && <div className="text-ink-3">{n.reason}</div>}
                    {n.lastError && <div className="text-bad">{n.lastError}</div>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
