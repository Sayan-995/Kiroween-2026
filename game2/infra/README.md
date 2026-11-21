# Deploying game2 to Azure

The web client runs on Azure Static Web Apps (Free plan). The match server runs as one container on Azure Container Apps (Consumption plan, region `centralindia`). The image is stored on Docker Hub. Terraform keeps its state in an Azure storage account.

The commands are for PowerShell, run from the `game2` folder unless a folder is named. You need `terraform`, `az` (logged in with `az login`), `docker`, `node` and `pnpm`.

```powershell
$env:ARM_SUBSCRIPTION_ID = az account show --query id -o tsv
```

## 1. Create the state storage (once)

```powershell
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap apply
terraform -chdir=infra/bootstrap output -raw backend_config
```

The bootstrap keeps its own state in a local file, `infra/bootstrap/terraform.tfstate`. Keep that file; it is not committed.

## 2. Fill in backend.hcl

Copy `infra/envs/azure-prod/backend.hcl.example` to `infra/envs/azure-prod/backend.hcl` and paste in the values printed by the last command above. `backend.hcl` is ignored by git.

## 3. Build and push the server image

The build context is the repository root, because game2 uses the SyncEngine packages next to it. Run these from the repository root:

```powershell
docker login -u sayan1234abdx
docker build -f game2/Dockerfile -t sayan1234abdx/game2-match-server:1.0.0 .
docker push sayan1234abdx/game2-match-server:1.0.0
```

Use a new tag for every release. The repository on Docker Hub must be public.

## 4. Create the Azure resources

Create a Docker Hub access token (Account settings, Personal access token, read-only is enough) and keep it in an environment variable, never in a file:

```powershell
$env:TF_VAR_dockerhub_token = Read-Host "Docker Hub token"
terraform -chdir=infra/envs/azure-prod init -backend-config=backend.hcl
terraform -chdir=infra/envs/azure-prod plan -var image_tag=1.0.0
terraform -chdir=infra/envs/azure-prod apply -var image_tag=1.0.0
```

To release a new server image later, push it with a new tag and apply again with `-var image_tag=<new tag>`.

## 5. Build and upload the client

The client needs the server address at build time. If the terrain assets are not built yet, run `pnpm assets:prepare` first.

```powershell
pnpm dev:syncengine
pnpm dev:libs
$env:VITE_MATCH_SERVER = terraform -chdir=infra/envs/azure-prod output -raw server_wss_url
pnpm --filter @game2/client-web build
Remove-Item Env:VITE_MATCH_SERVER
```

Upload the build folder with the Static Web Apps CLI. The deployment key is passed in an environment variable so it does not appear in the command line:

```powershell
$env:SWA_CLI_DEPLOYMENT_TOKEN = terraform -chdir=infra/envs/azure-prod output -raw static_web_app_api_key
npx --yes @azure/static-web-apps-cli@2.1.0 deploy packages/client-web/dist --env production
Remove-Item Env:SWA_CLI_DEPLOYMENT_TOKEN
```

Open the address from `terraform -chdir=infra/envs/azure-prod output -raw client_url`. The build is about 130 MB; the Free plan allows 250 MB. A `?server=wss://...` parameter in the page address still overrides the built-in server address.

## Server logs

```powershell
az containerapp logs show -n game2-server -g game2-rg --follow
```

The same lines are kept for 30 days in the Log Analytics workspace `game2-server-logs`.

## Costs and behaviour

- The server keeps one replica running at all times (min_replicas = 1), so there is no cold start. It is billed while idle, at a lower rate; check the pricing pages.
- The server runs at most one copy (0.25 vCPU, 0.5 Gi), because rooms live in its memory. A restart or a new image ends all rooms. The client and server must be released together, because the rules version (now 4) must match.
- Container Apps Consumption has a monthly free grant of vCPU seconds, memory seconds and requests. A small game stays inside it or close to it. Log Analytics charges per GB ingested after its own free allowance; the server logs a few lines per player.
- Static Web Apps Free has no monthly charge. The storage account for the state costs a few cents a month.
- Prices change. Check the Azure pricing pages before relying on these numbers.

## Remove everything

```powershell
terraform -chdir=infra/envs/azure-prod destroy -var image_tag=1.0.0
```

The state storage from step 1 stays. To remove it too, run `terraform -chdir=infra/bootstrap destroy` after the environment is gone.
