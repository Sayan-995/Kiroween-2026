output "ec2_instance_id" {
  description = "ID of the Whiteboard EC2 instance."
  value       = aws_instance.whiteboard.id
}

output "ec2_public_ip" {
  description = "Public IPv4 address of the Whiteboard EC2 instance (Elastic IP when attached)."
  value       = local.effective_public_ip
}

output "ec2_public_dns" {
  description = "Public DNS hostname of the Whiteboard EC2 instance."
  value       = local.effective_public_dns
}

output "artifacts_bucket" {
  description = "S3 bucket storing deployment bundles."
  value       = aws_s3_bucket.artifacts.bucket
}

output "direct_http_url" {
  description = "Direct HTTP URL on EC2 (redirects browsers to HTTPS sslip.io domain)."
  value       = "http://${local.effective_public_ip}"
}

output "direct_ws_url" {
  description = "Direct WebSocket URL on EC2."
  value       = "ws://${local.effective_public_ip}:${var.port}"
}

output "app_url" {
  description = "Primary HTTPS URL to open the Whiteboard web app (Air Mode camera + crypto.randomUUID enabled)."
  value       = var.enable_cloudfront ? "https://${aws_cloudfront_distribution.whiteboard[0].domain_name}" : "https://${replace(local.effective_public_ip, ".", "-")}.sslip.io"
}

output "server_wss_url" {
  description = "Primary Secure WebSocket (WSS) URL for the Whiteboard server."
  value       = var.enable_cloudfront ? "wss://${aws_cloudfront_distribution.whiteboard[0].domain_name}" : "wss://${replace(local.effective_public_ip, ".", "-")}.sslip.io"
}
