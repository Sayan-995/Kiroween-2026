variable "aws_region" {
  description = "AWS region to deploy resources into."
  type        = string
  default     = "us-east-1"
}

variable "service_name" {
  description = "Name of the AWS App Runner service."
  type        = string
  default     = "whiteboard-sync-server"
}

variable "ecr_repo_name" {
  description = "Name of the Amazon ECR repository."
  type        = string
  default     = "whiteboard-sync-server"
}

variable "image_tag" {
  description = "Tag of the container image deployed to App Runner."
  type        = string
  default     = "latest"
}

variable "port" {
  description = "Port the server container listens on."
  type        = number
  default     = 8080
}

variable "cpu" {
  description = "Number of CPU units reserved for each instance (e.g., 1024 = 1 vCPU)."
  type        = string
  default     = "1024"
}

variable "memory" {
  description = "Amount of memory reserved for each instance in MB (e.g., 2048 = 2 GB)."
  type        = string
  default     = "2048"
}

variable "tags" {
  description = "Resource tags applied to all AWS resources."
  type        = map(string)
  default = {
    Project   = "Kiroween-Whiteboard"
    ManagedBy = "Terraform"
  }
}
