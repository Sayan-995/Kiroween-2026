# The production environment on Azure: the web client on Static Web Apps and the match server on Container Apps.
# Initialise with: terraform init -backend-config=backend.hcl

terraform {
  required_version = ">= 1.17.1, < 1.18.0"

  backend "azurerm" {}

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "5.14.0"
    }
  }
}

# The subscription comes from the ARM_SUBSCRIPTION_ID environment variable.
provider "azurerm" {
  features {}
}

variable "prefix" {
  description = "Start of the names of all resources."
  type        = string
  default     = "game2"
}

variable "server_location" {
  description = "Region of the match server."
  type        = string
  default     = "centralindia"
}

variable "static_web_app_location" {
  description = "Region of the Static Web Apps resource."
  type        = string
  default     = "eastasia"
}

variable "image_tag" {
  description = "Tag of the match server image on Docker Hub."
  type        = string
}

variable "dockerhub_username" {
  description = "Docker Hub user that pulls the image."
  type        = string
  default     = "sayan1234abdx"
}

variable "dockerhub_token" {
  description = "Docker Hub access token. Pass it as TF_VAR_dockerhub_token."
  type        = string
  sensitive   = true
}

locals {
  tags = { project = "game2" }
}

resource "azurerm_resource_group" "game" {
  name     = "${var.prefix}-rg"
  location = var.server_location
  tags     = local.tags
}

module "client" {
  source              = "../../modules/azure-client"
  name                = "${var.prefix}-client"
  resource_group_name = azurerm_resource_group.game.name
  location            = var.static_web_app_location
  tags                = local.tags
}

module "server" {
  source              = "../../modules/azure-server"
  name                = "${var.prefix}-server"
  resource_group_name = azurerm_resource_group.game.name
  location            = var.server_location
  # Docker Hub's registry API answers at index.docker.io; docker.io only redirects, so Azure's login check fails on it.
  image             = "index.docker.io/${var.dockerhub_username}/game2-match-server:${var.image_tag}"
  registry_server   = "index.docker.io"
  registry_username = var.dockerhub_username
  registry_password = var.dockerhub_token
  tags              = local.tags
}

output "client_url" {
  value = "https://${module.client.client_host}"
}

output "server_wss_url" {
  value = module.server.server_wss_url
}

output "static_web_app_api_key" {
  value     = module.client.deploy_token
  sensitive = true
}
