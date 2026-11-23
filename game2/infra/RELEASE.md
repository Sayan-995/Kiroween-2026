# Releasing game2: what runs where, and what to do after a change

`README.md` in this folder covers the first-time setup (state storage, `backend.hcl`, the first `apply`). This page is for every release after that: which services are used, and which steps a given change needs.

## What is used

| Part | Service | What it holds | Set up by |
| --- | --- | --- | --- |
| Web client (the game page and all assets) | Cloudflare Pages, Free plan, project `kiroween-game2` | The static build in `packages/client-web/dist` | `wrangler pages deploy` (not Terraform) |
| Match server | Azure Container Apps, Consumption plan, app `game2-server` in resource group `game2-rg`, region `centralindia` | One container from the Docker Hub image, port 8787, exactly one replica | Terraform, `infra/envs/azure-prod` |
| Server logs | Azure Log Analytics workspace `game2-server-logs` | 30 days of container logs | Terraform |
| Server image | Docker Hub, public repository `sayan1234abdx/game2-match-server` | One tag per server release | `docker build` and `docker push` |
| Terraform state | Azure storage account `game2tfstate…` in `game2-tfstate-rg`, container `tfstate`, key `azure-prod.tfstate` | The state of `envs/azure-prod` | Terraform, `infra/bootstrap` (local state, run once) |
| Old client host | Azure Static Web Apps `game2-client` (`eastasia`) | An older client upload; not used by players any more | Terraform |

The pieces of the code and where they end up:

- `packages/client-web` and the browser-only libraries (`sim`, `physics-rapier`, `creatures`, `net-client`) go into the client build.
- `packages/match-server` goes into the server image only.
- `packages/match-app` (the match rules), `packages/contracts` and `config/*.json` are used by both. The client bundles them at build time, and the Dockerfile copies them into the image.
- The SyncEngine packages in the repository root (`../packages`: contracts, canonical, transport, rooms, gateway, store and the rest) are used by both. The server image builds them, and the client uses them through `net-client`.
- Game assets are made from the source files by `pnpm assets:prepare` into `packages/client-web/public/assets/` and `public/asset-packs.json`. Both are ignored by git, so they exist only on the machine that builds them. They reach players only through a client build and a Pages deploy.

The client finds the server through `VITE_MATCH_SERVER`, which is read at build time. The server address does not change between releases, because it is the Container App's own host name.

## Before any release

Run these from `game2` in PowerShell:

```powershell
git status                      # Commit what you release, so the deploy matches a commit.
pnpm dev:syncengine             # Builds the SyncEngine packages the libraries link to.
pnpm dev:libs                   # Builds every game2 library except the client and the server.
pnpm lint
pnpm test
```

After that, push the branch (`git push`) so GitHub has what you deploy. Deploying does not need the push, and the push does not deploy anything: nothing here deploys on its own.

## Which steps a change needs

| What changed | Client (steps C) | Assets (step A, then C) | Server (steps S) | Terraform only (step T) |
| --- | --- | --- | --- | --- |
| Client code: `packages/client-web/src`, `index.html`, `public/` files (for example `public/brand`, `_headers`) | yes | | | |
| Browser-only libraries: `sim`, `physics-rapier`, `creatures`, `net-client` | yes | | | |
| Source assets (models, textures, sounds) or their config (`config/asset-packs.json`, `config/tpp-assets.json`, terrain, tree and mesh settings) | yes | yes | | |
| Forms, weapons, NPC, menu camera: `config/forms.json`, `config/weapons.json`, `config/npc.json`, `config/menu-camera.json` | yes | | | |
| Match rules or their config: `packages/match-app`, `config/match*.json`, `config/spawn-points.json` | yes | | yes | |
| Shared types: `packages/contracts` (game2) | yes | | yes | |
| SyncEngine: anything in the root `packages/` | yes | | yes | |
| Server code only: `packages/match-server` | | | yes | |
| `Dockerfile`, or the Node or pnpm version in it | | | yes | |
| Terraform files (`infra/**/*.tf`): size, region, log retention and so on | | | | yes |

If unsure, do the client and the server together. When the client and server do not match, the room refuses players. This always happens when `MATCH_APP_VERSION` in `packages/match-app/src/app.ts` changes (it is 8 now): that version must be raised whenever the actions, the state or the rules change, and then both sides must be released.

Release order when both change: server first (S), then client (C). For the few minutes in between, players on the old page are refused until they reload.

## Step A: rebuild the assets

```powershell
pnpm assets:prepare             # Everything: terrain, models, textures, sounds, then the download packs.
```

For one kind of asset, run only its step and then rebuild the packs, or the packs keep the old files:

```powershell
pnpm assets:trees               # or assets:meshes, assets:load
pnpm assets:packs
```

Check it locally with `pnpm dev:client` before releasing. `?packs=0` in the address loads the files one by one, which helps find a missing file.

## Steps C: build and deploy the client

```powershell
$env:VITE_MATCH_SERVER = terraform -chdir=infra/envs/azure-prod output -raw server_wss_url
pnpm --filter @game2/client-web build
Remove-Item Env:VITE_MATCH_SERVER
npx --yes wrangler@4.166.0 pages deploy packages/client-web/dist --project-name kiroween-game2 --branch main "--commit-dirty=true"
```

- `terraform output` needs `$env:ARM_SUBSCRIPTION_ID` and an `init`ed folder (see Step T). The address it prints is `wss://game2-server.ashymeadow-e79c4f08.centralindia.azurecontainerapps.io`. You can also set the variable to that address directly.
- Keep `"--commit-dirty=true"` in quotes in PowerShell.
- On a new PC, run `npx --yes wrangler@4.166.0 login` once.
- The build checks types first (`tsc --noEmit`), so a type error stops it before anything is uploaded.
- Cloudflare keeps every deployment. A bad one can be rolled back in the dashboard (Workers & Pages, `kiroween-game2`, Deployments, the older one, Rollback).

The game is at https://kiroween-game2.pages.dev. Reload with Ctrl+F5 if the old page stays: `_headers` lets the browser cache the assets for a long time, but not `index.html`.

## Steps S: build, push and roll out the server

Pick a new tag, one higher than the last one. The last release was `1.3.0`. Never reuse a tag: Azure does not pull a tag it already runs.

From the repository root (`Kiroween-2026`, not `game2`), because the image also builds the SyncEngine packages:

```powershell
docker login -u sayan1234abdx
docker build -f game2/Dockerfile -t sayan1234abdx/game2-match-server:1.4.0 .
docker push sayan1234abdx/game2-match-server:1.4.0
```

Then from `game2`:

```powershell
$env:ARM_SUBSCRIPTION_ID = az account show --query id -o tsv
$env:TF_VAR_dockerhub_token = Read-Host "Docker Hub token"
terraform -chdir=infra/envs/azure-prod init "-backend-config=backend.hcl"
terraform -chdir=infra/envs/azure-prod plan -var image_tag=1.4.0
terraform -chdir=infra/envs/azure-prod apply -var image_tag=1.4.0
Remove-Item Env:TF_VAR_dockerhub_token
```

- Keep `"-backend-config=backend.hcl"` in quotes in PowerShell. Without the quotes, Terraform says "No positional arguments are expected".
- The plan should change only the image of `module.server.azurerm_container_app.server`. If it wants to replace or delete anything else, stop and find out why first.
- The new image ends every running room, because rooms live in the server's memory. Release when nobody is playing.
- Docker must be running (Docker Desktop on Windows). Without Docker, build the image on another machine, or with `az acr build` after adding a registry, which is not set up.

Check that it is up:

```powershell
az containerapp revision list -n game2-server -g game2-rg -o table
az containerapp logs show -n game2-server -g game2-rg --follow
```

Then open the game, create a room and join it from a second browser window.

To go back, apply again with the previous tag (`-var image_tag=1.3.0`). If the rules version changed, deploy the matching older client too (Cloudflare rollback).

## Step T: infrastructure only

```powershell
$env:ARM_SUBSCRIPTION_ID = az account show --query id -o tsv
$env:TF_VAR_dockerhub_token = Read-Host "Docker Hub token"
terraform -chdir=infra/envs/azure-prod init "-backend-config=backend.hcl"
terraform -chdir=infra/envs/azure-prod plan -var image_tag=1.3.0
terraform -chdir=infra/envs/azure-prod apply -var image_tag=1.3.0
```

Always pass the tag that is running now, or the apply also changes the image. Read the plan before typing `yes`. Keep `max_replicas = 1`: a second copy would split the rooms between two processes.

## Secrets and files that stay local

- The Docker Hub token is only ever in `$env:TF_VAR_dockerhub_token`. Terraform keeps it as a secret of the Container App.
- `infra/envs/azure-prod/backend.hcl` and `infra/bootstrap/terraform.tfstate` are ignored by git. Keep a copy of both; without them a new PC cannot reach the state.
- `.env` files, `.tmp/`, `public/assets/` and `dist/` are never committed.

## Quick reference

| Change | Commands |
| --- | --- |
| Client code or game config | before-release checks, then C |
| Assets | before-release checks, A, then C |
| Rules, shared contracts or SyncEngine | before-release checks, S (new tag), then C |
| Server code only | before-release checks, then S (new tag) |
| Terraform | T with the current tag |