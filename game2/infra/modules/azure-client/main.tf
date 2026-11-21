# The web client: static files served by Azure Static Web Apps (Free plan).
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
  description = "Name of the client site."
  type        = string
}

variable "resource_group_name" {
  description = "Resource group that holds the site."
  type        = string
}

variable "location" {
  description = "Region of the site's resource. Static Web Apps serves the files from many places anyway."
  type        = string
}

variable "tags" {
  description = "Tags put on every resource."
  type        = map(string)
  default     = {}
}

resource "azurerm_static_web_app" "client" {
  name                = var.name
  resource_group_name = var.resource_group_name
  location            = var.location
  sku_tier            = "Free"
  sku_size            = "Free"
  tags                = var.tags
}

output "client_host" {
  description = "Host name of the site, without https://."
  value       = azurerm_static_web_app.client.default_host_name
}

output "deploy_token" {
  description = "Secret that lets the Static Web Apps CLI upload a build."
  value       = azurerm_static_web_app.client.api_key
  sensitive   = true
}
