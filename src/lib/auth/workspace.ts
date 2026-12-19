import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function requireWorkspace() {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();

  if (claimsError || !claimsData?.claims?.sub) {
    redirect("/login");
  }

  const userId = claimsData.claims.sub;
  const { data: memberships, error: membershipError } = await supabase
    .from("memberships")
    .select("organization_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1);

  if (membershipError) {
    throw new Error("We could not load your workspace membership. Please try again.");
  }

  const membership = memberships?.[0];
  if (!membership) {
    redirect("/onboarding");
  }

  const { data: organization, error: organizationError } = await supabase
    .from("organizations")
    .select("id, name")
    .eq("id", membership.organization_id)
    .single();

  if (organizationError || !organization) {
    throw new Error("We could not load your organization. Please contact support.");
  }

  const { data: profile } = await supabase
    .from("business_profiles")
    .select("business_name")
    .eq("organization_id", organization.id)
    .maybeSingle();

  if (!profile) {
    redirect("/onboarding");
  }

  return {
    userId,
    email: typeof claimsData.claims.email === "string" ? claimsData.claims.email : "",
    organizationId: organization.id,
    organizationName: profile.business_name || organization.name,
    role: membership.role,
  };
}
