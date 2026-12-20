import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { createClient } from "@/lib/supabase/server";

export default async function LoginPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (data?.claims?.sub) {
    redirect("/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-panel sm:p-9">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-sm font-bold text-white">R</div>
          <div><p className="text-base font-bold tracking-tight text-slate-950">RevenueOS <span className="text-brand">AI</span></p><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Growth workspace</p></div>
        </div>
        <h1 className="mt-9 text-2xl font-bold tracking-tight text-slate-950">Welcome to RevenueOS</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Sign in or create an account to manage your business workspace.</p>
        <AuthForm />
      </section>
    </main>
  );
}
