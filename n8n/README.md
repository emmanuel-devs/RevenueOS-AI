# Local n8n development environment

This folder runs n8n and its dedicated PostgreSQL database with Docker Compose. It is a development environment, not a production deployment.

## Requirements

- Docker Desktop installed and running on Windows.
- Docker Compose v2 available as `docker compose`.

## 1. Create local secrets

In PowerShell, from the repository root:

```powershell
Copy-Item n8n/.env.example n8n/.env
$dbPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$encryptionKey = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$envPath = "n8n/.env"
$content = Get-Content $envPath -Raw
$content = $content.Replace("REPLACE_WITH_A_RANDOM_PASSWORD", $dbPassword)
$content = $content.Replace("REPLACE_WITH_A_RANDOM_64_CHARACTER_HEX_KEY", $encryptionKey)
Set-Content -Path $envPath -Value $content -NoNewline
```

The encryption key must remain unchanged for the lifetime of this instance. Back it up securely. If lost or changed, credentials saved by n8n may no longer be decryptable. Never commit or share `n8n/.env`.

## 2. Validate Docker

```powershell
docker version
docker compose version
```

Both commands must work. If Docker cannot connect to its engine, open Docker Desktop and wait for it to finish starting.

## 3. Validate and start

From the repository root:

```powershell
docker compose --env-file n8n/.env -f n8n/docker-compose.yml config --quiet
docker compose --env-file n8n/.env -f n8n/docker-compose.yml up -d
docker compose --env-file n8n/.env -f n8n/docker-compose.yml ps
```

PostgreSQL must become healthy and n8n should show as running. Open [http://localhost:5678](http://localhost:5678) and create the n8n owner account with a unique password. The local stack has been verified with a Manual Trigger → Edit Fields test workflow and a container stop/start persistence check. The owner account and test workflow remained available after restarting without deleting volumes.

## Useful commands

```powershell
# Status
docker compose --env-file n8n/.env -f n8n/docker-compose.yml ps

# n8n logs
docker compose --env-file n8n/.env -f n8n/docker-compose.yml logs -f n8n

# Stop while preserving data
docker compose --env-file n8n/.env -f n8n/docker-compose.yml down

# Start again
docker compose --env-file n8n/.env -f n8n/docker-compose.yml up -d
```

Do not use `docker compose down -v` unless you intend to permanently remove both data volumes.

## Webhooks

The editor and local test webhooks are reachable on this computer at `http://localhost:5678`. External services cannot call localhost. When we implement external webhook integrations, we will configure a temporary HTTPS tunnel and set n8n's public webhook URL to that tunnel. Tunnels are for development only; production requires an always-on deployment with HTTPS and a stable domain.

## Data separation

- n8n internal data is stored in the `n8n_postgres_data` volume.
- n8n local application files are stored in `n8n_data`.
- RevenueOS customer and business data remains in Supabase.
- PostgreSQL is not exposed on a host port; the n8n editor is bound to localhost only.

## Upgrades and backups

The n8n image is pinned using `N8N_VERSION` in `.env`. Before upgrading, back up the database volume and encryption key. Change the image version deliberately and verify workflows after startup. Never rotate the encryption key as part of a routine upgrade.


## Secure event receiver workflow

Import `workflows/revenueos-secure-event-receiver.json` for the local application-to-n8n transport bridge. See `n8n/README.md`'s [local receiver instructions](README.md) and the workflow export's accompanying setup guidance in `docs/EVENT-INGRESS-SERVICE.md`. The Next.js receipt endpoint is the sole authoritative HMAC verifier; n8n forwards the raw binary body and signature headers unchanged. The workflow is committed but not yet imported or integration-tested locally. Keep it inactive until the local integration test is ready.
