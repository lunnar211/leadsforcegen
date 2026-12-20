import { NextResponse } from "next/server";
import { quotaConfigured, serviceClient } from "@/lib/quota";

// Public status endpoint (TASKS.md A7). Reports only whether each
// integration is configured and reachable — never secrets, keys, or
// counts. Supabase is probed with a one-row read behind a 5 s timeout;
// a slow or failing database reports `db: "error"`, never a hang.
export async function GET() {
  const aiConfigured = Boolean(
    process.env.GROQ_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.OPENROUTER_API_KEY,
  );
  const supabaseConfigured = quotaConfigured();

  let db: "ok" | "error" | "unconfigured" = "unconfigured";
  if (supabaseConfigured) {
    const client = serviceClient();
    if (client) {
      try {
        const probe = client.from("places").select("id").limit(1);
        const result = await Promise.race([
          probe.then((r) => r),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
        db = result && !result.error ? "ok" : "error";
      } catch {
        db = "error";
      }
    } else {
      db = "error";
    }
  }

  const healthy = supabaseConfigured && db === "ok";
  return NextResponse.json(
    {
      ok: healthy,
      data: {
        supabase: supabaseConfigured,
        db,
        ai: aiConfigured,
        dodo: Boolean(process.env.DODO_PAYMENTS_API_KEY && process.env.DODO_PAYMENTS_WEBHOOK_KEY && process.env.DODO_PRODUCT_PRO),
        posthog: Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY),
        neonAnalytics: Boolean(process.env.NEON_DATABASE_URL),
      },
    },
    { status: healthy ? 200 : 503 },
  );
}
