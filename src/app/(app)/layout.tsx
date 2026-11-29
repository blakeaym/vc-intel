import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { Nav } from "@/components/Nav";
import { requireUser } from "@/lib/auth/current";
import { showDemo } from "@/lib/queries";
import { killSwitchOn } from "@/lib/budget";

export const dynamic = "force-dynamic";

async function toggleDemo() {
  "use server";
  await requireUser();
  const jar = await cookies();
  jar.set("show_demo", jar.get("show_demo")?.value === "0" ? "1" : "0", { httpOnly: true, sameSite: "strict", path: "/" });
  revalidatePath("/", "layout");
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  const demo = await showDemo();
  const kill = killSwitchOn();
  return (
    <div className="mx-auto max-w-[1400px] md:grid md:grid-cols-[220px_1fr] md:gap-8 md:px-6">
      <aside className="border-b border-rule px-4 pt-4 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0 md:px-0 md:pt-6 md:pr-4">
        <div className="mb-3 flex items-baseline justify-between md:mb-6 md:block">
          <a href="/" className="block">
            <div className="eyebrow">Private research</div>
            <div className="font-serif text-[20px] font-semibold">vc-intel</div>
          </a>
        </div>
        <Nav />
        <div className="mt-6 hidden space-y-2 border-t border-rule pt-4 text-[12px] text-ink-2 md:block">
          <form action={toggleDemo} className="flex items-center justify-between">
            <span>Demo data</span>
            <button className={`rounded-sm border px-1.5 text-[11px] ${demo ? "border-demo/50 bg-demo-soft text-demo" : "border-rule-2"}`}>{demo ? "Shown" : "Hidden"}</button>
          </form>
          <div className="flex items-center justify-between">
            <span>Paid model calls</span>
            <span className={`text-[11px] ${kill ? "text-ink-3" : "text-good"}`}>{kill ? "Off (kill switch)" : "On"}</span>
          </div>
          <form action="/api/auth/logout" method="post">
            <button className="text-[12px] text-ink-3 underline underline-offset-2">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-5 md:px-0 md:py-8">
        {demo && (
          <div className="mb-4 rounded-md border border-demo/30 bg-demo-soft px-3 py-2 text-[12px] text-demo">
            Demo records are shown and marked <b>DEMO</b>. They are fictional and exist only for design review.{" "}
            <form action={toggleDemo} className="inline">
              <button className="underline underline-offset-2">Hide demo data</button>
            </form>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
