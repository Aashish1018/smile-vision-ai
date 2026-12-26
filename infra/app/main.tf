# The app itself. GitHub applies this (.github/workflows/aws.yml). With awake = false only what costs next to nothing is left:
# the photos' bucket, the images and the secrets. The service and its load balancer go.

terraform {
  required_version = "~> 1.17"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "s3" {
    key          = "app.tfstate"
    use_lockfile = true
  }
}

variable "region" { type = string }

variable "awake" {
  description = "Whether the service runs. It costs about $0.07 an hour while it does."
  type        = bool
}

variable "image_tag" {
  description = "The commit whose image runs."
  type        = string
  default     = "none"
}

variable "release" {
  description = "Counts up with every deploy, so that a new secret is picked up even if the code is the same."
  type        = number
  default     = 1
}

variable "ai_provider" {
  type    = string
  default = "google"
}

variable "ai_calls_a_day" {
  description = "For all visitors together, on our key. Their own keys have no limit."
  type        = number
  default     = 40
}

variable "has_ai_key" {
  type    = bool
  default = false
}

# Ephemeral: they pass through and are never written into Terraform's state.
variable "database_url" {
  type      = string
  sensitive = true
  ephemeral = true
  default   = "postgresql://unset"
}

variable "ai_key" {
  type      = string
  sensitive = true
  ephemeral = true
  default   = ""
}

provider "aws" {
  region = var.region
  default_tags { tags = { app = "smileos" } }
}

data "aws_caller_identity" "me" {}

locals {
  account = data.aws_caller_identity.me.account_id
  role    = "arn:aws:iam::${local.account}:role/smileos"
}

# --- Photos ---------------------------------------------------------------------------------------------------------------

resource "aws_s3_bucket" "photos" {
  bucket = "smileos-photos-${local.account}"
}

resource "aws_s3_bucket_public_access_block" "photos" {
  bucket                  = aws_s3_bucket.photos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# The promise of 30 days. The app deletes them too, but it can't while it's asleep.
resource "aws_s3_bucket_lifecycle_configuration" "photos" {
  bucket = aws_s3_bucket.photos.id
  rule {
    id     = "gone-after-30-days"
    status = "Enabled"
    filter {}
    expiration { days = 30 }
    abort_incomplete_multipart_upload { days_after_initiation = 1 }
  }
}

data "aws_iam_policy_document" "only_encrypted_connections" {
  statement {
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.photos.arn, "${aws_s3_bucket.photos.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "photos" {
  bucket     = aws_s3_bucket.photos.id
  policy     = data.aws_iam_policy_document.only_encrypted_connections.json
  depends_on = [aws_s3_bucket_public_access_block.photos]
}

# --- Images ---------------------------------------------------------------------------------------------------------------

resource "aws_ecr_repository" "app" {
  name                 = "smileos"
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last three"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}

# --- Secrets --------------------------------------------------------------------------------------------------------------

# Signs the visitors' tokens. Made here once, and nobody ever sees it.
ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "jwt" {
  name             = "/smileos/jwt-secret"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.jwt.result
  value_wo_version = 1
}

resource "aws_ssm_parameter" "database_url" {
  name             = "/smileos/database-url"
  type             = "SecureString"
  value_wo         = var.database_url
  value_wo_version = var.awake ? var.release : 0 # switching it off doesn't bring the address along
}

resource "aws_ssm_parameter" "ai_key" {
  count            = var.has_ai_key ? 1 : 0
  name             = "/smileos/ai-key"
  type             = "SecureString"
  value_wo         = var.ai_key
  value_wo_version = var.awake ? var.release : 0
}

# --- The service ----------------------------------------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "app" {
  name              = "/smileos"
  retention_in_days = 14
}

resource "aws_ecs_cluster" "app" {
  name = "smileos"
}

resource "aws_ecs_express_gateway_service" "app" {
  count                   = var.awake ? 1 : 0
  service_name            = "smileos"
  cluster                 = aws_ecs_cluster.app.name
  execution_role_arn      = "${local.role}-starts"
  infrastructure_role_arn = "${local.role}-builds"
  task_role_arn           = "${local.role}-runs"
  cpu                     = "1024"
  memory                  = "2048"
  cpu_architecture        = "ARM64" # a fifth cheaper
  health_check_path       = "/healthz"
  wait_for_steady_state   = true

  # One, because the limits on how often somebody may ask are counted in memory (ADR 11).
  scaling_target {
    min_task_count            = 1
    max_task_count            = 1
    auto_scaling_metric       = "AVERAGE_CPU"
    auto_scaling_target_value = 60
  }

  primary_container {
    image          = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    container_port = 8000

    aws_logs_configuration {
      log_group         = aws_cloudwatch_log_group.app.name
      log_stream_prefix = "app"
    }

    dynamic "environment" {
      for_each = {
        ENV              = "production"
        VISITORS         = "own"
        PHOTOS_IN        = "bucket"
        PHOTOS_BUCKET    = aws_s3_bucket.photos.id
        KEEP_PHOTOS_DAYS = "30"
        AI_PROVIDER      = var.ai_provider
        AI_CALLS_A_DAY   = tostring(var.ai_calls_a_day)
        AWS_REGION       = var.region
        CORS_ORIGINS     = "[]" # the page comes from the same address
        RELEASE          = "${var.image_tag}-${var.release}"
      }
      content {
        name  = environment.key
        value = environment.value
      }
    }

    dynamic "secret" {
      for_each = merge(
        { DATABASE_URL = aws_ssm_parameter.database_url.arn, JWT_SECRET = aws_ssm_parameter.jwt.arn },
        { for p in aws_ssm_parameter.ai_key : "AI_KEY" => p.arn },
      )
      content {
        name       = secret.key
        value_from = secret.value
      }
    }
  }
}

# --- When something breaks ------------------------------------------------------------------------------------------------

resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "errors"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "?ERROR ?\"level\\\": \\\"error\""
  metric_transformation {
    name          = "Errors"
    namespace     = "SmileOS"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "errors" {
  alarm_name          = "smileos-errors"
  alarm_description   = "Three errors in five minutes. The logs are in /smileos."
  namespace           = "SmileOS"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 3
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching" # asleep is fine
  alarm_actions       = ["arn:aws:sns:${var.region}:${local.account}:smileos-alarms"]
}

output "repository" { value = aws_ecr_repository.app.repository_url }

output "url" {
  value = one([for path in flatten(aws_ecs_express_gateway_service.app[*].ingress_paths) : path.endpoint if path.access_type == "PUBLIC"])
}
