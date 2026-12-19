/**
 * RevenueOS AI — hosted Supabase tenant-isolation smoke test
 *
 * Uses only the public anon/publishable key and two disposable email/password
 * test accounts. Never use a service-role key here.
 *
 * PowerShell:
 *   $env:SUPABASE_URL = "https://YOUR_PROJECT.supabase.co"
 *   $env:SUPABASE_ANON_KEY = "YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY"
 *   $env:TEST_USER_A_EMAIL = "..."
 *   $env:TEST_USER_A_PASSWORD = "..."
 *   $env:TEST_USER_B_EMAIL = "..."
 *   $env:TEST_USER_B_PASSWORD = "..."
 *   node .\scripts\test-tenant-rls.mjs
 *
 * The script creates two uniquely named test organizations and their
 * business profiles. It prints a cleanup SQL statement at the end.
 */

const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "TEST_USER_A_EMAIL",
  "TEST_USER_A_PASSWORD",
  "TEST_USER_B_EMAIL",
  "TEST_USER_B_PASSWORD",
];

const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error("Missing environment variables:", missing.join(", "));
  process.exit(1);
}

const baseUrl = process.env.SUPABASE_URL.replace(/\/$/, "");
const apiKey = process.env.SUPABASE_ANON_KEY;

async function request(path, { token, method = "GET", body, prefer } = {}) {
  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${token ?? apiKey}`,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }
  return { ok: response.ok, status: response.status, data };
}

async function signIn(email, password, label) {
  const result = await request("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  if (!result.ok || !result.data?.access_token || !result.data?.user?.id) {
    throw new Error(
      `${label} sign-in failed (HTTP ${result.status}): ${JSON.stringify(result.data)}`,
    );
  }
  return {
    label,
    token: result.data.access_token,
    userId: result.data.user.id,
  };
}

const results = [];
function record(name, passed, detail = "") {
  results.push({ name, passed, detail });
  console.log(`${passed ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function assert(condition, name, detail = "") {
  record(name, Boolean(condition), detail);
  return Boolean(condition);
}

async function main() {
  console.log("Signing in with the two disposable test accounts...");
  const [userA, userB] = await Promise.all([
    signIn(process.env.TEST_USER_A_EMAIL, process.env.TEST_USER_A_PASSWORD, "User A"),
    signIn(process.env.TEST_USER_B_EMAIL, process.env.TEST_USER_B_PASSWORD, "User B"),
  ]);

  const claimsA = JSON.parse(
    Buffer.from(userA.token.split(".")[1], "base64url").toString("utf8"),
  );
  console.log("\n--- AUTH DIAGNOSTICS ---");
  console.log("User A ID:", userA.userId);
  console.log("JWT subject:", claimsA.sub);
  console.log("JWT role:", claimsA.role);
  console.log("JWT audience:", claimsA.aud);
  const authCheckA = await request("/auth/v1/user", { token: userA.token });
  console.log("Authenticated user endpoint:", authCheckA.status);
  console.log("Authenticated user ID:", authCheckA.data?.id);

  const suffix = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const orgAName = `RLS TEST A ${suffix}`;
  const orgBName = `RLS TEST B ${suffix}`;

  async function createOrganization(user, name) {
    const organizationId = crypto.randomUUID();
    const insertResult = await request("/rest/v1/organizations", {
      token: user.token,
      method: "POST",
      prefer: "return=minimal",
      body: { id: organizationId, name, created_by: user.userId },
    });

    if (!insertResult.ok) {
      throw new Error(
        `${user.label} organization INSERT failed (HTTP ${insertResult.status}): ${JSON.stringify(insertResult.data)}`,
      );
    }

    const verification = await request(
      `/rest/v1/organizations?id=eq.${organizationId}&select=id,name`,
      { token: user.token },
    );

    if (
      !verification.ok ||
      !Array.isArray(verification.data) ||
      verification.data.length !== 1
    ) {
      throw new Error(
        `${user.label} organization INSERT succeeded, but SELECT verification failed (HTTP ${verification.status}): ${JSON.stringify(verification.data)}`,
      );
    }

    return verification.data[0];
  }

  console.log("Creating isolated test organizations...");
  const [orgA, orgB] = await Promise.all([
    createOrganization(userA, orgAName),
    createOrganization(userB, orgBName),
  ]);

  // The creator-owner trigger should create one owner membership automatically.
  const ownMembershipA = await request(
    `/rest/v1/memberships?organization_id=eq.${orgA.id}&user_id=eq.${userA.userId}&select=role`,
    { token: userA.token },
  );
  assert(
    ownMembershipA.ok && ownMembershipA.data?.some((row) => row.role === "owner"),
    "Organization creator automatically becomes owner",
    ownMembershipA.ok ? JSON.stringify(ownMembershipA.data) : `HTTP ${ownMembershipA.status}`,
  );

  const ownMembershipB = await request(
    `/rest/v1/memberships?organization_id=eq.${orgB.id}&user_id=eq.${userB.userId}&select=role`,
    { token: userB.token },
  );
  assert(
    ownMembershipB.ok && ownMembershipB.data?.some((row) => row.role === "owner"),
    "Second organization creator automatically becomes owner",
    ownMembershipB.ok ? JSON.stringify(ownMembershipB.data) : `HTTP ${ownMembershipB.status}`,
  );

  async function createProfile(user, organizationId, businessName) {
    return request("/rest/v1/business_profiles", {
      token: user.token,
      method: "POST",
      prefer: "return=representation",
      body: { organization_id: organizationId, business_name: businessName },
    });
  }

  const profileA = await createProfile(userA, orgA.id, `RLS TEST PROFILE A ${suffix}`);
  assert(
    profileA.ok && Array.isArray(profileA.data) && profileA.data.length === 1,
    "Owner can create their organization's business profile",
    `HTTP ${profileA.status}`,
  );

  const profileB = await createProfile(userB, orgB.id, `RLS TEST PROFILE B ${suffix}`);
  assert(
    profileB.ok && Array.isArray(profileB.data) && profileB.data.length === 1,
    "Second owner can create their own business profile",
    `HTTP ${profileB.status}`,
  );

  const crossOrgRead = await request(
    `/rest/v1/organizations?id=eq.${orgB.id}&select=id,name`,
    { token: userA.token },
  );
  assert(
    crossOrgRead.ok && Array.isArray(crossOrgRead.data) && crossOrgRead.data.length === 0,
    "User A cannot read User B's organization",
    crossOrgRead.ok ? `rows returned: ${crossOrgRead.data.length}` : `HTTP ${crossOrgRead.status}`,
  );

  const crossProfileRead = await request(
    `/rest/v1/business_profiles?organization_id=eq.${orgB.id}&select=id,business_name`,
    { token: userA.token },
  );
  assert(
    crossProfileRead.ok && Array.isArray(crossProfileRead.data) && crossProfileRead.data.length === 0,
    "User A cannot read User B's business profile",
    crossProfileRead.ok ? `rows returned: ${crossProfileRead.data.length}` : `HTTP ${crossProfileRead.status}`,
  );

  const attemptedUpdate = await request(
    `/rest/v1/organizations?id=eq.${orgB.id}`,
    {
      token: userA.token,
      method: "PATCH",
      prefer: "return=representation",
      body: { name: `UNAUTHORIZED CHANGE ${suffix}` },
    },
  );
  const verifyOrgB = await request(
    `/rest/v1/organizations?id=eq.${orgB.id}&select=name`,
    { token: userB.token },
  );
  const unchanged =
    verifyOrgB.ok &&
    Array.isArray(verifyOrgB.data) &&
    verifyOrgB.data.length === 1 &&
    verifyOrgB.data[0].name === orgBName;
  assert(
    attemptedUpdate.ok && Array.isArray(attemptedUpdate.data) &&
      attemptedUpdate.data.length === 0 && unchanged,
    "User A cannot modify User B's organization",
    `update rows: ${Array.isArray(attemptedUpdate.data) ? attemptedUpdate.data.length : "n/a"}; original name unchanged: ${unchanged}`,
  );

  const attemptedMembershipWrite = await request("/rest/v1/memberships", {
    token: userA.token,
    method: "POST",
    prefer: "return=representation",
    body: {
      organization_id: orgA.id,
      user_id: userB.userId,
      role: "admin",
    },
  });
  assert(
    !attemptedMembershipWrite.ok,
    "Authenticated client cannot write memberships directly",
    `HTTP ${attemptedMembershipWrite.status}`,
  );

  console.log("\n--- RESULTS ---");
  const passed = results.filter((item) => item.passed).length;
  const failed = results.length - passed;
  console.log(`${passed}/${results.length} checks passed; ${failed} failed.`);
  console.log("\nCreated test organizations:");
  console.log(`A: ${orgA.id} — ${orgAName}`);
  console.log(`B: ${orgB.id} — ${orgBName}`);
  console.log("\nAfter reviewing the results, run this in Supabase SQL Editor to remove the test organizations and cascading profiles/memberships:");
  console.log(
    `delete from public.organizations where id in ('${orgA.id}', '${orgB.id}');`,
  );
  console.log("Then delete the two disposable test users from Authentication → Users.");

  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nTEST RUN ABORTED:", error.message);
  process.exitCode = 1;
});
