# Deploying game2

The web client runs on Cloudflare Pages (Free plan), see step 5. The match server runs as one container on Azure Container Apps (Consumption plan, region `centralindia`). The image is stored on Docker Hub. Terraform keeps its state in an Azure storage account.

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
terraform -chdir=infra/envs/azure-prod init "-backend-config=backend.hcl"
terraform -chdir=infra/envs/azure-prod plan -var image_tag=1.0.0
terraform -chdir=infra/envs/azure-prod apply -var image_tag=1.0.0
```

To release a new server image later, push it with a new tag and apply again with `-var image_tag=<new tag>`.

## 5. Build and upload the client

The client needs the server address at build time. If the terrain assets are not built yet, run `pnpm assets:prepare` first. It also writes the download packs (`public/assets/packs/` and `public/asset-packs.json`, see `config/asset-packs.json`): the game downloads the three packs one after the other and starts once all of them are in (a pack marked `background` would be downloaded after the start instead). After running only one asset step (for example `pnpm assets:trees`), run `pnpm assets:packs` so the packs hold the new files. `?packs=0` in the page address loads every file on its own instead.

```powershell
pnpm dev:syncengine
pnpm dev:libs
$env:VITE_MATCH_SERVER = terraform -chdir=infra/envs/azure-prod output -raw server_wss_url
pnpm --filter @game2/client-web build
Remove-Item Env:VITE_MATCH_SERVER
```

Upload the build folder to Cloudflare Pages, project `kiroween-game2`. Run `npx --yes wrangler@4.166.0 login` once on a new PC; it opens the browser to sign in to Cloudflare.

```powershell
npx --yes wrangler@4.166.0 pages deploy packages/client-web/dist --project-name kiroween-game2 --branch main "--commit-dirty=true"
```

The game is at https://kiroween-game2.pages.dev. Cloudflare reads the cache and file-type rules from `packages/client-web/public/_headers`. Pages Free allows 20,000 files of up to 25 MiB each; the largest file is about 8 MB. A `?server=wss://...` parameter in the page address still overrides the built-in server address.

The client used to be served by Azure Static Web Apps (`client_url` in the Terraform outputs). In a test from the same browser, Static Web Apps delivered the large asset files at 0.4 to 0.6 MB/s while Cloudflare delivered 7 MB/s, so the client moved. The Static Web Apps resource is still in Terraform and still serves the older upload. To update it anyway:

```powershell
$env:SWA_CLI_DEPLOYMENT_TOKEN = terraform -chdir=infra/envs/azure-prod output -raw static_web_app_api_key
npx --yes @azure/static-web-apps-cli@2.1.0 deploy packages/client-web/dist --env production
Remove-Item Env:SWA_CLI_DEPLOYMENT_TOKEN
```

## Server logs

```powershell
az containerapp logs show -n game2-server -g game2-rg --follow
```

The same lines are kept for 30 days in the Log Analytics workspace `game2-server-logs`.

## Costs and behaviour

- The server keeps one replica running at all times (min_replicas = 1), so there is no cold start. It is billed while idle, at a lower rate; check the pricing pages.
- The server runs at most one copy (0.25 vCPU, 0.5 Gi), because rooms live in its memory. A restart or a new image ends all rooms. The client and server must be released together when the rules version (`MATCH_APP_VERSION` in `packages/match-app/src/app.ts`) changes, because it must match. `RELEASE.md` lists which changes need which steps.
- Container Apps Consumption has a monthly free grant of vCPU seconds, memory seconds and requests. A small game stays inside it or close to it. Log Analytics charges per GB ingested after its own free allowance; the server logs a few lines per player.
- Cloudflare Pages Free and Static Web Apps Free have no monthly charge. The storage account for the state costs a few cents a month.
- Prices change. Check the Azure pricing pages before relying on these numbers.

## Remove everything

```powershell
terraform -chdir=infra/envs/azure-prod destroy -var image_tag=1.0.0
```

The state storage from step 1 stays. To remove it too, run `terraform -chdir=infra/bootstrap destroy` after the environment is gone.
