"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ManualPaymentsQueue from "@/components/ManualPaymentsQueue";
import AdminMoney from "@/components/AdminMoney";
import AdminHealth from "@/components/AdminHealth";
import SupportInbox from "@/components/SupportInbox";
import CouponsManager from "@/components/CouponsManager";
import SiteSettings from "@/components/SiteSettings";
import AdminSecurity from "@/components/AdminSecurity";

type UserRow = { id: string; email: string; plan: string; role: string; is_active: boolean; created_at: string };
type PaymentRow = { id: string; email: string | null; gateway: string; amount: number; currency: string; status: string; created_at: string };
type ActivityEvent = { type: string; at: string; summary: string };
type MoneySummary = { captured: Record<string, number>; capturedCount: number; pendingCount: number } | null;
type Stats = { users: number; searches: number; leads: number; pro: number; banned: number; new7d: number; shownUsers: number; fakeBanned?: number; proManual?: number; proPaid?: number };

const TABS = [
  { id: "overview", label: "Overview", icon: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10" },
  { id: "users", label: "Users", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
  { id: "payments", label: "Payments", icon: "M2 8.5A2.5 2.5 0 0 1 4.5 6h15A2.5 2.5 0 0 1 22 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 15.5zM2 10h20" },
  { id: "approvals", label: "Approvals", icon: "M20 6L9 17l-5-5" },
  { id: "support", label: "Support", icon: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z" },
  { id: "coupons", label: "Coupons", icon: "M19 5L5 19M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM17.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" },
  { id: "settings", label: "Settings", icon: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" },
  { id: "health", label: "System health", icon: "M22 12h-4l-3 9L9 3l-3 9H2" },
  { id: "security", label: "Security & data", icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
  { id: "activity", label: "Activity", icon: "M12 8v4l3 3M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z" },
] as const;
type TabId = (typeof TABS)[number]["id"];
type UserFilter = "all" | "pro" | "free" | "active" | "banned";
type UserSort = "newest" | "oldest" | "email";

const PAGE_SIZE = 25;

function Icon({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// CSV cell with spreadsheet formula-injection guard.
function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Admin command centre (2026-12-17): attention queue first, one-tap
// jumps, searchable/filterable/sortable users with two-step confirm
// actions and CSV export. All data via owner-only server APIs; empty
// states are honest, never invented rows.
export default function AdminPanel() {
  const [tab, setTab] = useState<TabId>("overview");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [live, setLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityPartial, setActivityPartial] = useState(false);
  const [money, setMoney] = useState<MoneySummary>(null);
  const [stats, setStats] = useState<Stats>({ users: 0, searches: 0, leads: 0, pro: 0, banned: 0, new7d: 0, shownUsers: 0 });
  const [msg, setMsg] = useState("");
  const [userQuery, setUserQuery] = useState("");
  const [userFilter, setUserFilter] = useState<UserFilter>("all");
  const [userSort, setUserSort] = useState<UserSort>("newest");
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState<string>("");
  const [busyId, setBusyId] = useState<string>("");
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [u, a, m] = await Promise.allSettled([
      fetch("/api/admin/users").then((r) => r.json()),
      fetch("/api/admin/activity").then((r) => r.json()),
      fetch("/api/admin/money").then((r) => r.json()),
    ]);
    if (u.status === "fulfilled" && u.value?.ok && u.value.data) {
      setUsers(u.value.data.users || []);
      setPayments(u.value.data.payments || []);
      setStats({ banned: 0, new7d: 0, shownUsers: 0, ...u.value.data.stats });
      setLive(true);
    }
    if (a.status === "fulfilled" && a.value?.ok && Array.isArray(a.value.events)) {
      setActivity(a.value.events as ActivityEvent[]);
      setActivityPartial(Boolean(a.value.partial));
    }
    if (m.status === "fulfilled" && m.value?.ok && m.value.data) {
      setMoney({
        captured: m.value.data.captured || {},
        capturedCount: m.value.data.capturedCount || 0,
        pendingCount: m.value.data.pending?.count || 0,
      });
    }
    setUpdatedAt(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    setLoading(false);
  }, []);

  useEffect(() => { (async () => { await load(); })(); }, [load]);

  // Keyboard: "/" jumps to user search, 1-9 switch tabs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "/") { e.preventDefault(); setTab("users"); setTimeout(() => searchRef.current?.focus(), 50); }
      const n = Number(e.key);
      if (n >= 1 && n <= TABS.length) setTab(TABS[n - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
    setMsg("Refreshed.");
  }

  async function control(u: UserRow, action: "toggle-plan" | "toggle-active") {
    const key = `${u.id}:${action}`;
    if (confirming !== key) { setConfirming(key); return; }
    setConfirming("");
    if (!live) { setMsg("Admin API unavailable — connect Supabase to use live controls."); return; }
    setBusyId(key);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: u.id, action }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.ok) {
        setUsers((rows) => rows.map((r) => (r.id === u.id ? { ...r, ...d.data } : r)));
        setMsg(action === "toggle-plan" ? `${u.email} is now ${d.data.plan === "pro" ? "Pro" : "Free"}.` : `${u.email} ${d.data.is_active ? "reactivated" : "banned"}.`);
        void load();
      } else {
        setMsg(d.error || "Action failed.");
      }
    } catch {
      setMsg("Action failed — network error.");
    } finally {
      setBusyId("");
    }
  }

  const shownUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const rows = users.filter((u) =>
      (!q || u.email.toLowerCase().includes(q)) &&
      (userFilter === "all" ||
        (userFilter === "pro" && u.plan === "pro") ||
        (userFilter === "free" && u.plan !== "pro") ||
        (userFilter === "active" && u.is_active) ||
        (userFilter === "banned" && !u.is_active)),
    );
    return [...rows].sort((a, b) =>
      userSort === "email" ? a.email.localeCompare(b.email)
      : userSort === "oldest" ? a.created_at.localeCompare(b.created_at)
      : b.created_at.localeCompare(a.created_at),
    );
  }, [users, userQuery, userFilter, userSort]);

  const pageCount = Math.max(1, Math.ceil(shownUsers.length / PAGE_SIZE));
  const pageRows = shownUsers.slice((Math.min(page, pageCount) - 1) * PAGE_SIZE, Math.min(page, pageCount) * PAGE_SIZE);
  const conversion = stats.users > 0 ? ((stats.pro / stats.users) * 100).toFixed(1) : "0.0";
  const pending = money?.pendingCount || 0;

  function exportUsersCsv() {
    const lines = [
      ["email", "plan", "role", "status", "joined"].map(csvCell).join(","),
      ...shownUsers.map((u) => [u.email, u.plan, u.role, u.is_active ? "active" : "banned", String(u.created_at).slice(0, 10)].map(csvCell).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `leadsforcegen-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const attention = [
    { label: "Pending payments to verify", value: pending, tab: "approvals" as TabId, hot: pending > 0 },
    { label: `Banned users${stats.fakeBanned ? ` (+${stats.fakeBanned} fake probes excluded)` : ""}`, value: stats.banned, tab: "users" as TabId, hot: false, filter: "banned" as UserFilter },
    { label: "New users (7 days)", value: stats.new7d, tab: "users" as TabId, hot: false },
    { label: "Pro conversion", value: `${conversion}%`, tab: "payments" as TabId, hot: false },
  ];

  const cards = [
    ["Total users (real)", stats.users], [`Pro (${stats.proPaid ?? stats.pro} paid · ${stats.proManual ?? 0} manual)`, stats.pro],
    ["Searches", stats.searches], ["Leads generated", stats.leads],
  ] as const;

  const badges: Partial<Record<TabId, number>> = {
    users: stats.users || undefined,
    approvals: pending || undefined,
  };

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 py-8 sm:py-10">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">Admin Panel</h1>
          <p className="mt-0.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted">LeadsForceGen control room</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-fg" role="status">
          <span className="h-2 w-2 rounded-full" style={{ background: live ? "var(--success)" : "var(--warning)" }} aria-hidden="true" />
          {loading ? "Loading…" : live ? `Live data${updatedAt ? ` · ${updatedAt}` : ""}` : "Admin API unavailable"}
        </span>
        <span className="ml-auto flex gap-2">
          <button onClick={() => void refresh()} disabled={refreshing} className="btn-ghost px-3.5 text-sm" aria-busy={refreshing}>
            {refreshing ? <span className="spinner" aria-hidden="true" /> : null} Refresh
          </button>
          <button onClick={async () => { await fetch("/api/admin/login", { method: "DELETE" }); location.reload(); }} className="btn-ghost px-3.5 text-sm">Log out of admin</button>
        </span>
      </div>
      {msg && <p className="admin-enter mt-3 rounded-[var(--radius)] border border-border bg-surface p-3 text-sm text-fg" role="status">{msg}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[216px_minmax(0,1fr)]">
        <nav aria-label="Admin sections" className="flex gap-1.5 overflow-x-auto pb-1 lg:sticky lg:top-24 lg:flex-col lg:self-start lg:overflow-visible lg:pb-0">
          {TABS.map((t, i) => (
            <button
              key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined}
              title={`${t.label} (key ${i + 1})`}
              className={`flex shrink-0 items-center gap-2.5 rounded-[var(--radius)] px-3.5 text-left text-sm font-semibold transition-all lg:w-full ${tab === t.id ? "" : "hover:bg-surface"}`}
              style={tab === t.id
                ? { background: "var(--accent)", color: "var(--accent-fg)", minHeight: 44 }
                : { color: "var(--fg)", minHeight: 44 }}
            >
              <Icon d={t.icon} />
              <span className="whitespace-nowrap">{t.label}</span>
              {badges[t.id] ? (
                <span className="ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold"
                  style={tab === t.id
                    ? { background: "var(--accent-fg)", color: "var(--accent)" }
                    : { background: t.id === "approvals" ? "var(--cta)" : "var(--surface)", color: t.id === "approvals" ? "var(--cta-fg)" : "var(--muted)", border: "1px solid var(--border)" }}>
                  {badges[t.id]}
                </span>
              ) : null}
            </button>
          ))}
          <p className="mt-2 hidden px-3.5 text-[11px] leading-relaxed text-muted lg:block">Keys 1–0 switch sections. Press / to search users.</p>
        </nav>

        <div key={tab} className="admin-enter min-w-0">
          {tab === "overview" && (
            <section aria-label="Overview">
              {loading ? (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {attention.map((a) => (
                      <button key={a.label} type="button"
                        onClick={() => { if (a.filter) setUserFilter(a.filter); setTab(a.tab); }}
                        className="card card-hover p-4 text-left"
                        style={a.hot ? { borderColor: "var(--cta)" } : undefined}>
                        <p className="text-2xl font-extrabold tracking-tight" style={{ color: a.hot ? "var(--cta)" : "var(--fg)" }}>{a.value}</p>
                        <p className="mt-0.5 text-xs font-semibold text-muted">{a.label} →</p>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {cards.map(([k, v]) => (
                      <div key={k} className="card card-hover relative overflow-hidden p-4 sm:p-5">
                        <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: "var(--accent)" }} aria-hidden="true" />
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">{k}</p>
                        <p className="mt-1.5 text-3xl font-extrabold tracking-tight text-fg">{Number(v).toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                  <div className="card mt-4 p-5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="font-semibold text-fg">Plan split</h3>
                      <span className="text-sm text-muted">{stats.pro} Pro · {Math.max(0, stats.users - stats.pro)} Free · {conversion}% conversion</span>
                    </div>
                    <div className="split-bar mt-3" role="img" aria-label={`${conversion}% of users are Pro`}>
                      <span style={{ width: `${stats.users ? (stats.pro / stats.users) * 100 : 0}%`, background: "var(--cta)" }} />
                    </div>
                    {money && (
                      <p className="mt-3 text-sm text-muted">
                        Money: {Object.keys(money.captured).length === 0
                          ? "no captured revenue yet"
                          : Object.entries(money.captured).map(([cur, sum]) => `${cur} ${Number(sum).toLocaleString()}`).join(" · ")}
                        {" · "}{money.capturedCount} captured · {money.pendingCount} pending
                      </p>
                    )}
                  </div>
                </>
              )}
              <div className="card mt-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-semibold text-fg">Recent payments</h3>
                  <button type="button" className="btn-ghost ml-auto px-3 py-1.5 text-xs" onClick={() => setTab("payments")}>Open money page</button>
                </div>
                {payments.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">No payments recorded yet. Enable a gateway (Payments tab shows the finance view) or approve a manual proof.</p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {payments.slice(0, 8).map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2 first:border-t-0 first:pt-0">
                        <span className="font-medium text-fg">{p.email || "—"}</span>
                        <span className="text-muted">{p.gateway}</span>
                        <span className="ml-auto font-semibold text-fg">{p.currency} {Number(p.amount).toLocaleString()}</span>
                        <span className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold capitalize text-muted">{p.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="card mt-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-semibold text-fg">Latest activity</h3>
                  <button type="button" className="btn-ghost ml-auto px-3 py-1.5 text-xs" onClick={() => setTab("activity")}>Full log</button>
                </div>
                {activity.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">No activity recorded yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm text-muted">
                    {activity.slice(0, 6).map((a, i) => (
                      <li key={i}>• <span className="font-semibold capitalize text-fg">{a.type}</span> — {a.summary} <span className="text-xs">({String(a.at).slice(0, 16).replace("T", " ")})</span></li>
                    ))}
                  </ul>
                )}
                {activityPartial && <p className="mt-3 text-xs text-muted">Some activity sources could not be loaded — this list may be incomplete.</p>}
              </div>
              <p className="mt-4 text-xs text-muted">
                {live
                  ? "Live data from Supabase, served by the owner-only admin API. The browser never receives database credentials."
                  : "Admin data is unavailable — the admin API could not be reached (Supabase not configured or the schema has not been applied yet)."}
              </p>
            </section>
          )}

          {tab === "users" && (
            <section aria-label="Users">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-lg font-bold tracking-tight text-fg">Users {live ? "" : "(unavailable)"}</h2>
                <span className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-muted">
                  {shownUsers.length} shown{stats.shownUsers && stats.users > stats.shownUsers ? ` of latest ${stats.shownUsers} (${stats.users} total)` : ""}
                </span>
                <span className="ml-auto flex w-full max-w-md gap-2">
                  <input
                    ref={searchRef}
                    type="search" value={userQuery} onChange={(e) => { setUserQuery(e.target.value); setPage(1); }}
                    placeholder="Search users by email…  ( / )" aria-label="Search users by email"
                    className="input"
                  />
                  <button type="button" onClick={exportUsersCsv} disabled={!shownUsers.length} className="btn-ghost shrink-0 px-3 text-sm">CSV</button>
                </span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter users">
                {(["all", "pro", "free", "active", "banned"] as UserFilter[]).map((f) => (
                  <button key={f} type="button" onClick={() => { setUserFilter(f); setPage(1); }} aria-pressed={userFilter === f}
                    className="rounded-full px-3 py-1.5 text-xs font-bold capitalize transition-colors"
                    style={userFilter === f
                      ? { background: "var(--accent)", color: "var(--accent-fg)" }
                      : { border: "1px solid var(--border)", color: "var(--muted)" }}>
                    {f}
                  </button>
                ))}
                <label className="ml-auto flex items-center gap-2 text-xs font-semibold text-muted">
                  Sort
                  <select value={userSort} onChange={(e) => setUserSort(e.target.value as UserSort)} className="input !min-h-[36px] !w-auto !py-1 text-sm" aria-label="Sort users">
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="email">Email A–Z</option>
                  </select>
                </label>
              </div>
              <div className="card mt-3 overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead className="bg-surface text-left">
                    <tr className="text-xs font-bold uppercase tracking-[0.12em] text-muted">
                      <th className="px-4 py-3">Email</th><th className="px-4 py-3">Plan</th><th className="hidden px-4 py-3 md:table-cell">Role</th><th className="px-4 py-3">Status</th><th className="hidden px-4 py-3 md:table-cell">Joined</th><th className="px-4 py-3">Controls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((u) => {
                      const planKey = `${u.id}:toggle-plan`;
                      const activeKey = `${u.id}:toggle-active`;
                      return (
                        <tr key={u.id} className="border-t border-border transition-colors hover:bg-surface">
                          <td className="px-4 py-3">
                            <span className="flex items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold uppercase"
                                style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--accent-text)" }} aria-hidden="true">
                                {u.email.slice(0, 2)}
                              </span>
                              <span className="break-all font-medium text-fg">{u.email}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {u.plan === "pro"
                              ? <span className="inline-flex rounded-full px-2.5 py-1 text-xs font-bold text-cta-fg" style={{ background: "var(--cta)" }}>PRO</span>
                              : <span className="inline-flex rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-muted">FREE</span>}
                          </td>
                          <td className="hidden px-4 py-3 text-muted md:table-cell">{u.role}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-2 text-muted">
                              <span className="h-2 w-2 rounded-full" style={{ background: u.is_active ? "var(--success)" : "var(--danger)" }} aria-hidden="true" />
                              {u.is_active ? "Active" : "Banned"}
                            </span>
                          </td>
                          <td className="hidden px-4 py-3 text-muted md:table-cell">{String(u.created_at).slice(0, 10)}</td>
                          <td className="px-4 py-3">
                            <span className="flex flex-wrap gap-2">
                              <button onClick={() => void control(u, "toggle-plan")} disabled={busyId === planKey}
                                className="btn-ghost !min-h-[44px] px-3 py-1 text-xs"
                                style={confirming === planKey ? { borderColor: "var(--cta)", color: "var(--cta)" } : undefined}>
                                {busyId === planKey ? "Saving…" : confirming === planKey ? `Confirm ${u.plan === "pro" ? "Free" : "Pro"}?` : u.plan === "pro" ? "Make Free" : "Make Pro"}
                              </button>
                              <button onClick={() => void control(u, "toggle-active")} disabled={busyId === activeKey}
                                className="btn-ghost !min-h-[44px] px-3 py-1 text-xs"
                                style={confirming === activeKey ? { borderColor: "var(--danger)", color: "var(--danger)" } : undefined}>
                                {busyId === activeKey ? "Saving…" : confirming === activeKey ? (u.is_active ? "Confirm ban?" : "Confirm reactivate?") : u.is_active ? "Ban" : "Reactivate"}
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {pageRows.length === 0 && (
                      <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-muted">
                        {loading ? "Loading users…" : "No users match this search/filter."}
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              {pageCount > 1 && (
                <div className="mt-3 flex items-center justify-center gap-3 text-sm">
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>← Prev</button>
                  <span className="font-semibold text-muted">Page {Math.min(page, pageCount)} of {pageCount}</span>
                  <button type="button" className="btn-ghost px-3 py-1.5 text-xs" disabled={page >= pageCount} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>Next →</button>
                </div>
              )}
              <p className="mt-3 text-xs text-muted">Plan/ban changes ask for a second tap to confirm, then save immediately and are written to the activity log.</p>
            </section>
          )}

          {tab === "payments" && <AdminMoney />}
          {tab === "approvals" && <ManualPaymentsQueue />}
          {tab === "support" && <SupportInbox />}
          {tab === "coupons" && <CouponsManager />}
          {tab === "settings" && <SiteSettings />}
          {tab === "health" && <AdminHealth />}
          {tab === "security" && <AdminSecurity />}
          {tab === "activity" && (
            <section aria-label="Activity log" className="card p-5">
              <h3 className="font-semibold text-fg">Activity log</h3>
              <p className="mt-1 text-xs text-muted">Real events from signups, payments, approvals, support tickets, and coupons — newest first.</p>
              {activity.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No activity recorded yet.</p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm text-muted">
                  {activity.map((a, i) => (
                    <li key={i} className="border-t border-border pt-2 first:border-t-0 first:pt-0">
                      <span className="font-semibold capitalize text-fg">{a.type}</span> — {a.summary}
                      <span className="block text-xs">{String(a.at).slice(0, 16).replace("T", " ")}</span>
                    </li>
                  ))}
                </ul>
              )}
              {activityPartial && <p className="mt-3 text-xs text-muted">Some activity sources could not be loaded — this list may be incomplete.</p>}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
