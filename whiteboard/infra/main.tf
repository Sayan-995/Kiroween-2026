data "aws_caller_identity" "current" {}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

data "aws_ssm_parameter" "al2023_ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

data "aws_eip" "existing" {
  count = var.eip_allocation_id != "" ? 1 : 0
  id    = var.eip_allocation_id
}

locals {
  bundle_md5           = filemd5(var.bundle_path)
  bundle_key           = "releases/whiteboard-bundle-latest.tar.gz"
  effective_public_ip  = var.eip_allocation_id != "" ? data.aws_eip.existing[0].public_ip : aws_instance.whiteboard.public_ip
  effective_public_dns = var.eip_allocation_id != "" ? data.aws_eip.existing[0].public_dns : aws_instance.whiteboard.public_dns
}

# Private S3 bucket holding the pre-built Whiteboard release tarball
resource "aws_s3_bucket" "artifacts" {
  bucket        = "${var.service_name}-artifacts-${data.aws_caller_identity.current.account_id}-${var.aws_region}"
  force_destroy = true

  tags = var.tags
}

resource "aws_s3_bucket_public_access_block" "artifacts" {
  bucket = aws_s3_bucket.artifacts.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "bundle" {
  bucket = aws_s3_bucket.artifacts.id
  key    = local.bundle_key
  source = var.bundle_path
  etag   = local.bundle_md5
}

# IAM role allowing EC2 to pull the bundle from S3 and support SSM Session Manager
resource "aws_iam_role" "ec2" {
  name = "${var.service_name}-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "ec2.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })

  tags = var.tags
}

resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.ec2.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "s3_read" {
  name = "${var.service_name}-s3-artifacts-read"
  role = aws_iam_role.ec2.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = [aws_s3_bucket.artifacts.arn]
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject"]
        Resource = ["${aws_s3_bucket.artifacts.arn}/*"]
      }
    ]
  })
}

resource "aws_iam_instance_profile" "ec2" {
  name = "${var.service_name}-ec2-profile"
  role = aws_iam_role.ec2.name
}

# Security group allowing HTTP/HTTPS web + WebSocket traffic
resource "aws_security_group" "whiteboard" {
  name        = "${var.service_name}-sg"
  description = "Security group for Whiteboard SyncEngine EC2 instance"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "HTTP (Nginx reverse proxy for Web UI + WebSocket)"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "Direct WebSocket server port"
    from_port   = var.port
    to_port     = var.port
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  dynamic "ingress" {
    for_each = var.ssh_cidr != "" ? [var.ssh_cidr] : []
    content {
      description = "Optional SSH access"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [ingress.value]
    }
  }

  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = var.tags
}

# EC2 instance hosting Nginx (SPA frontend + WS proxy) and Whiteboard SyncEngine WebSocket server
resource "aws_instance" "whiteboard" {
  ami                         = data.aws_ssm_parameter.al2023_ami.value
  instance_type               = var.instance_type
  subnet_id                   = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids      = [aws_security_group.whiteboard.id]
  iam_instance_profile        = aws_iam_instance_profile.ec2.name
  associate_public_ip_address = true
  user_data_replace_on_change = true

  user_data_base64 = base64encode(templatefile("${path.module}/user_data.sh.tftpl", {
    bucket     = aws_s3_bucket.artifacts.bucket
    bundle_key = aws_s3_object.bundle.key
    aws_region = var.aws_region
    port       = var.port
  }))

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required"
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = 20
    encrypted             = true
    delete_on_termination = true
  }

  tags = merge(var.tags, {
    Name = var.service_name
  })

  depends_on = [
    aws_s3_object.bundle,
    aws_iam_role_policy.s3_read,
    aws_iam_role_policy_attachment.ssm_core,
  ]
}

resource "aws_eip_association" "whiteboard" {
  count         = var.eip_allocation_id != "" ? 1 : 0
  instance_id   = aws_instance.whiteboard.id
  allocation_id = data.aws_eip.existing[0].id
}

# CloudFront HTTPS / WSS termination in front of EC2 (enables browser crypto.randomUUID + Air Mode camera)
resource "aws_cloudfront_distribution" "whiteboard" {
  count = var.enable_cloudfront ? 1 : 0

  enabled             = true
  is_ipv6_enabled     = true
  comment             = "HTTPS/WSS reverse proxy for ${var.service_name} on EC2"
  default_root_object = "index.html"
  price_class         = "PriceClass_200"

  origin {
    domain_name = local.effective_public_dns
    origin_id   = "whiteboard-ec2"

    custom_origin_config {
      http_port                = 80
      https_port               = 443
      origin_protocol_policy   = "http-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 60
      origin_keepalive_timeout = 60
    }
  }

  default_cache_behavior {
    target_origin_id       = "whiteboard-ec2"
    allowed_methods        = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
    cached_methods         = ["GET", "HEAD"]
    viewer_protocol_policy = "redirect-to-https"
    compress               = true

    # Managed-CachingDisabled + Managed-AllViewer ensures WebSocket Upgrade requests pass cleanly to EC2
    cache_policy_id          = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
    origin_request_policy_id = "216adef6-5c7f-47e4-b989-5492eafa07d3"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = var.tags
}
