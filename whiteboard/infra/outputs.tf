output "ecr_repository_url" {
  description = "URL of the Amazon ECR repository for pushing container images."
  value       = aws_ecr_repository.whiteboard.repository_url
}

output "server_url" {
  description = "Public HTTPS URL of the Whiteboard server."
  value       = "https://${aws_apprunner_service.whiteboard.service_url}"
}

output "server_wss_url" {
  description = "Public WSS (Secure WebSocket) URL for frontend connections."
  value       = "wss://${aws_apprunner_service.whiteboard.service_url}"
}
