"use client";

import { useState } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { EventAuditLog } from "@/components/event-audit-log";

const navigation = [
  { label: "Overview", icon: "◫" },
  { label: "Advertising", icon: "↗" },
  { label: "Inbox", icon: "▤", count: "4" },
  { label: "Customers", icon: "◎" },
  { label: "Orders", icon: "▣" },
  { label: "Automations", icon: "⌘" },
  { label: "Event audit", icon: "◷" },
];

const secondaryNavigation = [
  { label: "Integrations", icon: "⛓" },
  { label: "Settings", icon: "⚙" },
];

function NavLink({
  label,
  icon,
  active,
  count,
  onClick,
}: {
  label: string;
  icon: string;
  active?: boolean;
  count?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${active ? "bg-brand-soft font-semibold text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"}`}
    >
      <span className="w-5 text-center text-base" aria-hidden="true">{icon}</span>
      <span className="flex-1">{label}</span>
      {count ? <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-brand">{count}</span> : null}
    </button>
  );
}

export function DashboardShell({
  workspaceName,
  userEmail,
  role,
  todayLabel,
  monthLabel,
}: {
  workspaceName: string;
  userEmail: string;
  role: string;
  todayLabel: string;
  monthLabel: string;
}) {
  const [active, setActive] = useState("Overview");
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebar = (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex h-[76px] items-center gap-3 border-b border-slate-100 px-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-sm font-bold text-white">R</div>
        <div>
          <p className="text-[15px] font-bold tracking-tight text-slate-950">RevenueOS <span className="text-brand">AI</span></p>
          <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Growth workspace</p>
        </div>
      </div>
      <div className="px-4 pt-6">
        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace</p>
        <div className="mb-6 flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-xs font-bold text-amber-800">S</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-800">{workspaceName}</p>
            <p className="mt-0.5 text-[10px] capitalize text-slate-500">Business workspace · {role}</p>
          </div>
          <span className="rounded-full bg-brand-soft px-2 py-1 text-[9px] font-semibold capitalize text-brand">{role}</span>
        </div>
        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Manage</p>
        <nav className="space-y-1" aria-label="Main navigation">
          {navigation.map((item) => (
            <NavLink key={item.label} {...item} active={active === item.label} onClick={() => { setActive(item.label); setMobileOpen(false); }} />
          ))}
        </nav>
        <p className="mb-2 mt-8 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">Workspace setup</p>
        <nav className="space-y-1" aria-label="Workspace settings">
          {secondaryNavigation.map((item) => (
            <NavLink key={item.label} {...item} active={active === item.label} onClick={() => { setActive(item.label); setMobileOpen(false); }} />
          ))}
        </nav>
      </div>
      <div className="mt-auto border-t border-slate-100 p-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            <p className="text-xs font-semibold text-slate-700">Workspace connected</p>
          </div>
          <p className="mt-1.5 text-[11px] leading-5 text-slate-500">Connect your business accounts to activate live data.</p>
        </div>
        <div className="mt-4 flex items-center gap-3 px-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-600">ES</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-800">{userEmail || "Account"}</p>
            <p className="text-[10px] capitalize text-slate-400">{role}</p>
          </div>
          <SignOutButton />
        </div>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-canvas">
      <div className="flex min-h-screen">
        <div className="hidden lg:block">{sidebar}</div>
        {mobileOpen ? <div className="fixed inset-0 z-40 lg:hidden"><button aria-label="Close navigation" className="absolute inset-0 bg-slate-950/30" onClick={() => setMobileOpen(false)} /> <div className="relative z-10 h-full w-[280px]">{sidebar}</div></div> : null}
        <main className="min-w-0 flex-1">
          <header className="flex h-[76px] items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
            <div className="flex items-center gap-3">
              <button type="button" aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="rounded-lg border border-slate-200 px-2.5 py-2 text-slate-600 lg:hidden">☰</button>
              <div>
                <p className="text-xs text-slate-400">Workspace / <span className="text-slate-600">{active}</span></p>
                <h1 className="mt-0.5 text-sm font-bold text-slate-900">{active}</h1>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden rounded-full border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-500 sm:inline-flex">{monthLabel} · Demo data</span>
              <button type="button" aria-label="Notifications" className="relative rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50">♧<span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand" /></button>
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-[11px] font-bold text-brand">{(userEmail || "U").slice(0, 1).toUpperCase()}</div>
            </div>
          </header>
          <div className="mx-auto max-w-[1440px] px-5 py-8 sm:px-8 lg:px-10">
            {active === "Overview" ? <Overview todayLabel={todayLabel} /> : active === "Event audit" ? <EventAuditLog /> : <SectionPlaceholder section={active} />}
          </div>
        </main>
      </div>
    </div>
  );
}

function Overview({ todayLabel }: { todayLabel: string }) {
  return (
    <>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-brand">{todayLabel}</p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-[30px]">Good morning. Here&apos;s your business pulse.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Your growth, conversations and sales operations will come together here as you connect your business.</p>
        </div>
        <button type="button" className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-lg bg-brand px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:self-auto">＋ <span>Connect a channel</span></button>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Ad spend" value="—" detail="Connect Meta Ads to see spend" icon="↗" />
        <MetricCard label="New conversations" value="—" detail="Connect WhatsApp to get started" icon="▤" />
        <MetricCard label="Orders" value="—" detail="Orders will appear here" icon="▣" />
        <MetricCard label="Revenue" value="—" detail="Verified payments only" icon="₦" />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[1.55fr_1fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:p-6">
          <div className="flex items-center justify-between">
            <div><h3 className="text-sm font-bold text-slate-900">Growth performance</h3><p className="mt-1 text-xs text-slate-400">Your acquisition and revenue overview</p></div>
            <span className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] text-slate-500">Last 30 days⌄</span>
          </div>
          <div className="mt-8 flex h-[190px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 text-center">
            <div><div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-lg text-brand">⌁</div><p className="mt-3 text-sm font-semibold text-slate-700">Your performance story starts here</p><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-400">Once your advertising and sales channels are connected, this chart will show how activity turns into revenue.</p></div>
          </div>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-slate-500"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-brand" />Ad spend</span><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-emerald-500" />Revenue</span><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-amber-400" />Orders</span></div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:p-6">
          <div className="flex items-center justify-between"><div><h3 className="text-sm font-bold text-slate-900">Workspace readiness</h3><p className="mt-1 text-xs text-slate-400">Your setup checklist</p></div><span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-700">In progress</span></div>
          <div className="mt-6 space-y-5">
            <SetupStep number="01" title="Set up your business profile" description="Add your business details and timezone" status="Next step" />
            <SetupStep number="02" title="Add your product catalogue" description="Give your sales assistant accurate information" />
            <SetupStep number="03" title="Connect WhatsApp" description="Bring customer conversations into one inbox" />
            <SetupStep number="04" title="Connect Meta Ads" description="Bring campaign performance into RevenueOS" />
          </div>
        </section>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:p-6">
          <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">Recent activity</h3><span className="text-[11px] text-slate-400">Live activity will appear here</span></div>
          <div className="mt-5 flex items-center gap-3 rounded-xl bg-slate-50 p-4"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-brand shadow-sm">✳</div><div><p className="text-xs font-semibold text-slate-700">Your workspace is ready for setup</p><p className="mt-1 text-[11px] text-slate-400">Connect your first business integration to begin.</p></div></div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel sm:p-6">
          <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">AI operations</h3><span className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-400"><i className="h-1.5 w-1.5 rounded-full bg-slate-300" />Not connected</span></div>
          <div className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center"><div className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-500">⌘</div><p className="mt-3 text-xs font-semibold text-slate-700">No automations running yet</p><p className="mt-1 text-[11px] text-slate-400">Your workflows will be visible here after n8n is connected.</p></div>
        </section>
      </div>
      <p className="mt-8 text-center text-[10px] text-slate-400">RevenueOS AI · Early access workspace · All metrics are intentionally empty until real integrations are connected.</p>
    </>
  );
}

function MetricCard({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel"><div className="flex items-center justify-between"><p className="text-xs font-medium text-slate-500">{label}</p><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-sm text-brand">{icon}</span></div><p className="mt-4 text-[28px] font-bold tracking-tight text-slate-900">{value}</p><p className="mt-1 text-[11px] text-slate-400">{detail}</p></div>;
}

function SetupStep({ number, title, description, status }: { number: string; title: string; description: string; status?: string }) {
  return <div className="flex gap-3"><div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-[10px] font-bold text-slate-400">{number}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-semibold text-slate-800">{title}</p>{status ? <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[9px] font-semibold text-brand">{status}</span> : null}</div><p className="mt-1 text-[11px] text-slate-400">{description}</p></div></div>;
}

function SectionPlaceholder({ section }: { section: string }) {
  return <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-panel"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-xl text-brand">✳</div><h2 className="mt-4 text-lg font-bold text-slate-900">{section}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">This workspace section is part of the RevenueOS roadmap. Its functionality will be implemented and connected to real business data in a later development phase.</p><span className="mt-5 inline-flex rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-semibold text-slate-500">Planned · Not yet available</span></div>;
}
