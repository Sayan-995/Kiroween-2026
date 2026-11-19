# The match server: one container on Azure Container Apps (Consumption plan) with logs in Log Analytics.
# Rooms live in the memory of the process, so the app must never run more than one copy.
# The inputs and outputs are not Azure specific, so a module for another cloud can offer the same ones.

terraform {
  required_version = ">= 1.17.1, < 1.18.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "5.14.0"
    }
  }
}

variable "name" {
  description = "Name of the server. Also the prefix of the supporting resources."
  type        = string
}

variable "resource_group_name" {
  description = "Resource group that holds the server."
  type        = string
}

variable "location" {
  description = "Region of the server."
  type        = string
}

variable "image" {
  description = "Image to run, for example docker.io/sayan1234abdx/game2-match-server:1.0.0."
  type        = string
}

variable "registry_server" {
  description = "Registry the image is pulled from."
  type        = string
  default     = "docker.io"
}

variable "registry_username" {
  description = "User name for the registry."
  type        = string
}

variable "registry_password" {
  description = "Password or access token for the registry. Kept as a secret of the app."
  type        = string
  sensitive   = true
}

variable "port" {
  description = "Port the server listens on."
  type        = number
  default     = 8787
}

variable "tags" {
  description = "Tags put on every resource."
  type        = map(string)
  default     = {}
}

resource "azurerm_log_analytics_workspace" "server" {
  name                = "${var.name}-logs"
  resource_group_name = var.resource_group_name
  location            = var.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  tags                = var.tags
}

resource "azurerm_container_app_environment" "server" {
  name                       = "${var.name}-env"
  resource_group_name        = var.resource_group_name
  location                   = var.location
  logs_destination           = "log-analytics"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.server.id
  tags                       = var.tags
}

resource "azurerm_container_app" "server" {
  name                         = var.name
  resource_group_name          = var.resource_group_name
  container_app_environment_id = azurerm_container_app_environment.server.id
  revision_mode                = "Single"
  tags                         = var.tags

  secret {
    name  = "registry-password"
    value = var.registry_password
  }

  registry {
    server               = var.registry_server
    username             = var.registry_username
    password_secret_name = "registry-password"
  }

  ingress {
    external_enabled           = true
    target_port                = var.port
    transport                  = "auto"
    allow_insecure_connections = false

    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 1
    max_replicas = 1

    container {
      name   = "match-server"
      image  = var.image
      cpu    = 0.25
      memory = "0.5Gi"

      env {
        name  = "PORT"
        value = tostring(var.port)
      }
    }
  }
}

output "server_wss_url" {
  description = "Address the clients connect to."
  value       = "wss://${azurerm_container_app.server.ingress[0].fqdn}"
}
