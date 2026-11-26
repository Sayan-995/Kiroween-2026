# Deploying Whiteboard SyncEngine Server to AWS

This Terraform configuration provisions an **Amazon ECR repository** and an **AWS App Runner** service.
AWS App Runner provides:
- Fully managed container execution without complex VPC or NAT Gateway costs.
- Native, automatic **HTTPS / WSS (Secure WebSocket)** public endpoint.
- Zero manual SSL certificate configuration.

---

## Prerequisites

1. **AWS CLI** installed and authenticated (`aws configure`).
2. **Terraform** (`>= 1.5.0`) installed.
3. **Docker** installed and running.

---

## Deployment Steps

Run all commands from the **repository root** unless specified otherwise.

### 1. Initialize Terraform & Create the ECR Repository

```bash
cd whiteboard/infra
terraform init
terraform apply -target=aws_ecr_repository.whiteboard -target=aws_ecr_lifecycle_policy.whiteboard -target=aws_iam_role.apprunner_ecr_access -target=aws_iam_role_policy_attachment.apprunner_ecr_access -auto-approve
cd ../..
```

Print your ECR repository URL:
```bash
$ECR_REPO = (terraform -chdir=whiteboard/infra output -raw ecr_repository_url)
echo $ECR_REPO
```

---

### 2. Build and Push the Container Image to ECR

Log in to Amazon ECR:
```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $ECR_REPO
```

Build the container image from the repository root:
```bash
docker build -f whiteboard/Dockerfile -t "${ECR_REPO}:latest" -t "${ECR_REPO}:1.0.0" .
```

Push to Amazon ECR:
```bash
docker push "${ECR_REPO}:latest"
docker push "${ECR_REPO}:1.0.0"
```

---

### 3. Deploy the AWS App Runner Service

Apply the full Terraform plan to provision the App Runner service:

```bash
cd whiteboard/infra
terraform apply -auto-approve
```

When finished, Terraform will print your public WebSocket URL:
```bash
Outputs:
server_wss_url = "wss://<service-id>.us-east-1.awsapprunner.com"
```

---

### 4. Connect the Cloudflare Frontend

Bake this new AWS server URL into the Cloudflare frontend build:

```powershell
$env:VITE_WS_URL = (terraform -chdir=whiteboard/infra output -raw server_wss_url)
pnpm --filter @syncengine/whiteboard exec vite build
Remove-Item Env:VITE_WS_URL

cd whiteboard
npx --yes wrangler@4.166.0 pages deploy dist --project-name kiroween-whiteboard --branch main "--commit-dirty=true"
cd ..
```
