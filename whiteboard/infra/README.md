# Deploying Whiteboard to AWS EC2

This Terraform configuration provisions an **Amazon EC2 instance** running Amazon Linux 2023 with:
- **Node.js 24 LTS** + `whiteboard.service` (`systemd`) running the SyncEngine WebSocket server on port `8080`.
- **Caddy v2** (`caddy.service`) serving the built Vite React SPA (including `/wasm/` and `/models/` for Air Mode), terminating **automatic Let's Encrypt HTTPS / WSS** via `<ec2-ip>.sslip.io`, and proxying WebSocket upgrades on `/` to `127.0.0.1:8080`.
- **Elastic IP association** (`eip_allocation_id`) attaching your Elastic IP so the public IPv4 and `.sslip.io` URL stay permanent across Stop/Start or replacement.
- An **S3 deployment bucket** storing release bundles and an **IAM Instance Profile** with SSM Session Manager + scoped S3 read access.

---

## Prerequisites

1. **AWS CLI** authenticated (`aws login` or `aws configure`).
2. **Terraform** (`>= 1.5.0`) installed.
3. **Node.js 20+** and **pnpm** installed locally.

---

## One-Command Deploy

From the repository root:

```powershell
.\whiteboard\infra\deploy.ps1
```

What it does:
1. Compiles `@syncengine/*` and the Whiteboard backend (`tsc -b` -> `whiteboard/dist/`).
2. Builds the Whiteboard React UI (`vite build --outDir dist-web` -> `whiteboard/dist-web/`).
3. Packages the runtime bundle into `whiteboard/infra/.build/whiteboard-bundle.tar.gz`.
4. Exports short-lived AWS credentials (supports `aws login`), runs `terraform apply -auto-approve` (attaching `eip_allocation_id`), and refreshes the running EC2 instance + Caddy TLS config via SSM without changing the Elastic IP.
5. Prints `app_url` (`https://<ip>.sslip.io`), `server_wss_url` (`wss://<ip>.sslip.io`), `ec2_instance_id`, and `ec2_public_ip`.

---

## Tear Down

```powershell
terraform -chdir=whiteboard/infra destroy -auto-approve
```
*(Detaches the Elastic IP association without deleting a pre-existing Elastic IP allocation passed via `eip_allocation_id`.)*
