import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/onboarding-form";
import { createClient } from "@/lib/supabase/server";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();

  if (!claimsData?.claims?.sub) {
    redirect("/login");
  }

  const userId = claimsData.claims.sub;
  const { data: memberships } = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", userId)
    .limit(1);

  if (memberships?.[0]) {
    const { data: profile } = await supabase
      .from("business_profiles")
      .select("id")
      .eq("organization_id", memberships[0].organization_id)
      .maybeSingle();

    if (profile) redirect("/");
  }

  const params = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-5 py-12">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-panel sm:p-9">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-sm font-bold text-white">R</div>
        <p className="mt-7 text-xs font-semibold uppercase tracking-[0.15em] text-brand">Workspace setup</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Set up your business</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">Create your first workspace. You can connect channels and add your catalogue later.</p>
        {params.error ? <p role="alert" className="mt-5 rounded-lg bg-amber-50 p-3 text-sm leading-5 text-amber-800">{params.error}</p> : null}
        <OnboardingForm />
      </section>
    </main>
  );
}
