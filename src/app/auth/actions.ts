"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createWorkspace(formData: FormData) {
  const organizationName = String(formData.get("organizationName") || "").trim();
  const businessName = String(formData.get("businessName") || "").trim();
  const industry = String(formData.get("industry") || "").trim();

  if (organizationName.length < 2 || organizationName.length > 120) {
    redirect("/onboarding?error=Enter%20an%20organization%20name%20between%202%20and%20120%20characters.");
  }
  if (businessName.length < 2 || businessName.length > 160) {
    redirect("/onboarding?error=Enter%20a%20business%20name%20between%202%20and%20160%20characters.");
  }

  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();

  if (claimsError || !claimsData?.claims?.sub) {
    redirect("/login");
  }

  const userId = claimsData.claims.sub;
  const { data: existingMemberships, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", userId)
    .limit(1);

  if (membershipError) {
    redirect("/onboarding?error=We%20could%20not%20check%20your%20workspace.%20Please%20try%20again.");
  }

  let organizationId = existingMemberships?.[0]?.organization_id;

  if (!organizationId) {
    // Use a known UUID and a minimal insert response. The database trigger creates
    // the owner membership; a follow-up SELECT is intentionally not coupled to INSERT.
    organizationId = randomUUID();
    const { error: organizationError } = await supabase
      .from("organizations")
      .insert({ id: organizationId, name: organizationName, created_by: userId });

    if (organizationError) {
      redirect("/onboarding?error=We%20could%20not%20create%20your%20workspace.%20Please%20try%20again.");
    }
  }

  const { error: profileError } = await supabase
    .from("business_profiles")
    .insert({
      organization_id: organizationId,
      business_name: businessName,
      industry: industry || null,
      country_code: "NG",
      default_currency: "NGN",
      timezone: "Africa/Lagos",
    });

  if (profileError && profileError.code !== "23505") {
    redirect("/onboarding?error=Your%20workspace%20was%20created%2C%20but%20the%20business%20profile%20could%20not%20be%20saved.%20Please%20retry.");
  }

  redirect("/");
}
