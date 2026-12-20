/**
 * RevenueOS AI — authenticated RLS test for integration event tables.
 *
 * Phase 1:
 *   Creates two disposable organizations using two disposable Auth users.
 *   Prints a SQL seed script for Supabase SQL Editor.
 *
 * Phase 2:
 *   Set TEST_ORG_A_ID and TEST_ORG_B_ID to the printed IDs and rerun.
 *   Verifies both users can read their own rows and neither can read the
 *   other organization's rows across all five integration tables.
 *
 * Uses only the public anon/publishable key. Never use a service-role key.
 *
 * Required environment:
 *   SUPABASE_URL
 *   SUPABASE_ANON_KEY
 *   TEST_USER_A_EMAIL / TEST_USER_A_PASSWORD
 *   TEST_USER_B_EMAIL / TEST_USER_B_PASSWORD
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
    Authorization: \`Bearer \${token ?? apiKey}\`,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(\`\${baseUrl}\${path}\`, {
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
      \`\${label} sign-in failed (HTTP \${result.status}): \${JSON.stringify(result.data)}\`,
    );
  }
  return {
    label,
    token: result.data.access_token,
    userId: result.data.user.id,
  };
}

function sqlSeed(orgA, orgB) {
  return \`-- RevenueOS AI integration-table RLS test seed.
-- Run this whole script in Supabase SQL Editor after Phase 1.
-- It creates harmless rows for each disposable organization.
do $$
declare
  org_a uuid := '\${orgA}';
  org_b uuid := '\${orgB}';
  connection_a uuid;
  connection_b uuid;
  event_a uuid;
  event_b uuid;
begin
  insert into public.integration_connections (
    organization_id, provider, provider_account_id, status, display_name
  ) values (
    org_a, 'test_provider', 'rls-test-a-' || gen_random_uuid()::text,
    'connected', 'Temporary RLS test A'
  ) returning id into connection_a;

  insert into public.integration_connections (
    organization_id, provider, provider_account_id, status, display_name
  ) values (
    org_b, 'test_provider', 'rls-test-b-' || gen_random_uuid()::text,
    'connected', 'Temporary RLS test B'
  ) returning id into connection_b;

  insert into public.integration_events (
    organization_id, integration_connection_id, event_type, source_system,
    source_dedupe_key, idempotency_key, payload
  ) values (
    org_a, connection_a, 'test.rls.created', 'test',
    'rls-test-source-a-' || gen_random_uuid()::text,
    'rls-test-idempotency-a-' || gen_random_uuid()::text,
    '{"test": true, "tenant": "A"}'::jsonb
  ) returning id into event_a;

  insert into public.integration_events (
    organization_id, integration_connection_id, event_type, source_system,
    source_dedupe_key, idempotency_key, payload
  ) values (
    org_b, connection_b, 'test.rls.created', 'test',
    'rls-test-source-b-' || gen_random_uuid()::text,
    'rls-test-idempotency-b-' || gen_random_uuid()::text,
    '{"test": true, "tenant": "B"}'::jsonb
  ) returning id into event_b;

  insert into public.event_inbox (
    organization_id, event_id, consumer_name, idempotency_key, status
  ) values
    (org_a, event_a, 'rls-test-consumer', 'rls-inbox-a-' || gen_random_uuid()::text, 'received'),
    (org_b, event_b, 'rls-test-consumer', 'rls-inbox-b-' || gen_random_uuid()::text, 'received');

  insert into public.automation_runs (
    organization_id, event_id, workflow_name, status
  ) values
    (org_a, event_a, 'rls-test-workflow', 'queued'),
    (org_b, event_b, 'rls-test-workflow', 'queued');
end;
$$;

-- The event trigger should also have created one event_outbox row per event.
select
  (select count(*) from public.integration_connections where organization_id in ('\${orgA}', '\${orgB}')) as connections_seeded,
  (select count(*) from public.integration_events where organization_id in ('\${orgA}', '\${orgB}')) as events_seeded,
  (select count(*) from public.event_outbox where organization_id in ('\${orgA}', '\${orgB}')) as outbox_rows_seeded,
  (select count(*) from public.event_inbox where organization_id in ('\${orgA}', '\${orgB}')) as inbox_rows_seeded,
  (select count(*) from public.automation_runs where organization_id in ('\${orgA}', '\${orgB}')) as automation_runs_seeded;
\`;
}

async function createOrganization(user, name) {
  const organizationId = crypto.randomUUID();
  const inserted = await request("/rest/v1/organizations", {
    token: user.token,
    method: "POST",
    prefer: "return=minimal",
    body: { id: organizationId, name, created_by: user.userId },
  });
  if (!inserted.ok) {
    throw new Error(
      \`\${user.label} organization creation failed (HTTP \${inserted.status}): \${JSON.stringify(inserted.data)}\`,
    );
  }
  const membership = await request(
    \`/rest/v1/memberships?organization_id=eq.\${organizationId}&user_id=eq.\${user.userId}&select=role\`,
    { token: user.token },
  );
  if (!membership.ok || !membership.data?.some((row) => row.role === "owner")) {
    throw new Error(
      \`\${user.label} owner membership verification failed: \${JSON.stringify(membership.data)}\`,
    );
  }
  return organizationId;
}

const tables = [
  "integration_connections",
  "integration_events",
  "event_outbox",
  "event_inbox",
  "automation_runs",
];

async function main() {
  const [userA, userB] = await Promise.all([
    signIn(process.env.TEST_USER_A_EMAIL, process.env.TEST_USER_A_PASSWORD, "Test User A"),
    signIn(process.env.TEST_USER_B_EMAIL, process.env.TEST_USER_B_PASSWORD, "Test User B"),
  ]);
  console.log("Both temporary users signed in successfully.");

  const orgA = process.env.TEST_ORG_A_ID;
  const orgB = process.env.TEST_ORG_B_ID;

  if (!orgA || !orgB) {
    console.log("\nPhase 1: creating two isolated test organizations...");
    const suffix = crypto.randomUUID().slice(0, 8);
    const [createdA, createdB] = await Promise.all([
      createOrganization(userA, \`REVENUEOS INTEGRATION RLS A \${suffix}\`),
      createOrganization(userB, \`REVENUEOS INTEGRATION RLS B \${suffix}\`),
    ]);
    console.log("Test User A organization:", createdA);
    console.log("Test User B organization:", createdB);
    console.log("\nNext, run the following SQL in Supabase SQL Editor to seed test rows:");
    console.log(sqlSeed(createdA, createdB));
    console.log("After seeding, set TEST_ORG_A_ID and TEST_ORG_B_ID to these IDs and rerun this script.");
    console.log("\nCleanup SQL (run only after Phase 2 verification):");
    console.log(\`delete from public.organizations where id in ('\${createdA}', '\${createdB}');\`);
    console.log("Then delete the two temporary users from Authentication → Users.");
    return;
  }

  console.log("\nPhase 2: checking authenticated tenant isolation...");
  const results = [];
  function record(name, passed, detail) {
    results.push({ name, passed: Boolean(passed) });
    console.log(\`\${passed ? "PASS" : "FAIL"}  \${name} — \${detail}\`);
  }

  for (const table of tables) {
    for (const [user, ownOrg, label] of [
      [userA, orgA, "A"],
      [userB, orgB, "B"],
    ]) {
      const own = await request(
        \`/rest/v1/\${table}?organization_id=eq.\${ownOrg}&select=id&limit=5\`,
        { token: user.token },
      );
      record(
        \`User \${label} can read own \${table}\`,
        own.ok && Array.isArray(own.data) && own.data.length > 0,
        own.ok ? \`rows: \${own.data.length}\` : \`HTTP \${own.status}: \${JSON.stringify(own.data)}\`,
      );
    }

    const crossA = await request(
      \`/rest/v1/\${table}?organization_id=eq.\${orgB}&select=id&limit=5\`,
      { token: userA.token },
    );
    record(
      \`User A cannot read User B \${table}\`,
      crossA.ok && Array.isArray(crossA.data) && crossA.data.length === 0,
      crossA.ok ? \`rows returned: \${crossA.data.length}\` : \`HTTP \${crossA.status}: \${JSON.stringify(crossA.data)}\`,
    );

    const crossB = await request(
      \`/rest/v1/\${table}?organization_id=eq.\${orgA}&select=id&limit=5\`,
      { token: userB.token },
    );
    record(
      \`User B cannot read User A \${table}\`,
      crossB.ok && Array.isArray(crossB.data) && crossB.data.length === 0,
      crossB.ok ? \`rows returned: \${crossB.data.length}\` : \`HTTP \${crossB.status}: \${JSON.stringify(crossB.data)}\`,
    );
  }

  const passed = results.filter((result) => result.passed).length;
  const failed = results.length - passed;
  console.log(\`\n\${passed}/\${results.length} checks passed; \${failed} failed.\`);
  console.log("\nAfter reviewing the results, clean up with this SQL in Supabase SQL Editor:");
  console.log(\`delete from public.organizations where id in ('\${orgA}', '\${orgB}');\`);
  console.log("Then delete the two temporary users from Authentication → Users.");
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nTEST RUN ABORTED:", error.message);
  process.exitCode = 1;
});
