# What the owner of the account sets up once, from CloudShell (deploy/aws.sh): who may do what, and when to raise the alarm
# about money. GitHub can't change any of this. It only gets to use the roles that are made here.

terraform {
  required_version = "~> 1.17"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.75" }
  }
  backend "s3" {
    key          = "account.tfstate"
    use_lockfile = true
  }
}

variable "region" { type = string }

variable "repository" {
  description = "Whose main branch may deploy, as owner/name."
  type        = string
}

variable "email" {
  description = "Who hears about costs and errors."
  type        = string
}

variable "budget_usd" {
  description = "A month's costs, credits included, that you want to hear about."
  type        = number
  default     = 15
}

provider "aws" {
  region = var.region
  default_tags { tags = { app = "smileos" } }
}

data "aws_caller_identity" "me" {}

locals {
  account = data.aws_caller_identity.me.account_id
  photos  = "arn:aws:s3:::smileos-photos-${local.account}"
  state   = "arn:aws:s3:::smileos-state-${local.account}"
}

# --- GitHub, without a key ------------------------------------------------------------------------------------------------

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "only_our_main_branch" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.repository}:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "github" {
  name               = "smileos-github"
  assume_role_policy = data.aws_iam_policy_document.only_our_main_branch.json
}

data "aws_iam_policy_document" "github" {
  statement {
    sid       = "State"
    actions   = ["s3:ListBucket", "s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = [local.state, "${local.state}/app.tfstate", "${local.state}/app.tfstate.tflock"]
  }
  statement {
    # Setting the bucket up, but not reading what's in it: photos are nobody's business here.
    sid = "PhotosBucket"
    actions = [
      "s3:CreateBucket", "s3:DeleteBucket", "s3:ListBucket", "s3:GetBucket*", "s3:PutBucket*", "s3:GetLifecycleConfiguration",
      "s3:PutLifecycleConfiguration", "s3:GetEncryptionConfiguration", "s3:PutEncryptionConfiguration",
      "s3:GetAccelerateConfiguration", "s3:GetReplicationConfiguration",
    ]
    resources = [local.photos]
  }
  statement {
    sid       = "Images"
    actions   = ["ecr:*"]
    resources = ["arn:aws:ecr:${var.region}:${local.account}:repository/smileos"]
  }
  statement {
    sid       = "Secrets"
    actions   = ["ssm:PutParameter", "ssm:DeleteParameter", "ssm:GetParameter", "ssm:GetParameters", "ssm:AddTagsToResource", "ssm:ListTagsForResource"]
    resources = ["arn:aws:ssm:${var.region}:${local.account}:parameter/smileos/*"]
  }
  statement {
    sid       = "Logs"
    actions   = ["logs:*"]
    resources = ["arn:aws:logs:${var.region}:${local.account}:log-group:/smileos*"]
  }
  statement {
    sid       = "Alarms"
    actions   = ["cloudwatch:*"]
    resources = ["arn:aws:cloudwatch:${var.region}:${local.account}:alarm:smileos*"]
  }
  statement {
    sid = "Looking"
    actions = [
      "ecr:GetAuthorizationToken", "ssm:DescribeParameters", "logs:DescribeLogGroups", "ec2:Describe*",
      "elasticloadbalancing:Describe*", "cloudwatch:DescribeAlarms",
    ]
    resources = ["*"]
  }
  statement {
    sid       = "TheService"
    actions   = ["ecs:*"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "aws:RequestedRegion"
      values   = [var.region]
    }
  }
  statement {
    sid       = "HandOutTheRolesBelow"
    actions   = ["iam:PassRole", "iam:GetRole"]
    resources = [aws_iam_role.starts.arn, aws_iam_role.runs.arn, aws_iam_role.builds.arn]
  }
  statement {
    # The first service in a new account needs roles that AWS writes itself.
    sid       = "FirstTime"
    actions   = ["iam:CreateServiceLinkedRole"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "iam:AWSServiceName"
      values   = ["ecs.amazonaws.com", "elasticloadbalancing.amazonaws.com", "ecs.application-autoscaling.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "github" {
  name   = "deploy"
  role   = aws_iam_role.github.id
  policy = data.aws_iam_policy_document.github.json
}

# --- What the service runs as ---------------------------------------------------------------------------------------------

data "aws_iam_policy_document" "used_by" {
  for_each = toset(["ecs-tasks.amazonaws.com", "ecs.amazonaws.com"])
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = [each.key]
    }
  }
}

# Fetches the image and the secrets, before our code runs.
resource "aws_iam_role" "starts" {
  name               = "smileos-starts"
  assume_role_policy = data.aws_iam_policy_document.used_by["ecs-tasks.amazonaws.com"].json
}

resource "aws_iam_role_policy_attachment" "starts" {
  role       = aws_iam_role.starts.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "reads_secrets" {
  statement {
    actions   = ["ssm:GetParameters"]
    resources = ["arn:aws:ssm:${var.region}:${local.account}:parameter/smileos/*"]
  }
}

resource "aws_iam_role_policy" "reads_secrets" {
  name   = "secrets"
  role   = aws_iam_role.starts.id
  policy = data.aws_iam_policy_document.reads_secrets.json
}

# Puts up the load balancer and its certificate.
resource "aws_iam_role" "builds" {
  name               = "smileos-builds"
  assume_role_policy = data.aws_iam_policy_document.used_by["ecs.amazonaws.com"].json
}

resource "aws_iam_role_policy_attachment" "builds" {
  role       = aws_iam_role.builds.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSInfrastructureRoleforExpressGatewayServices"
}

# Our code. It can reach the photos and nothing else.
resource "aws_iam_role" "runs" {
  name               = "smileos-runs"
  assume_role_policy = data.aws_iam_policy_document.used_by["ecs-tasks.amazonaws.com"].json
}

data "aws_iam_policy_document" "photos" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${local.photos}/scans/*"]
  }
  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.photos]
  }
}

resource "aws_iam_role_policy" "photos" {
  name   = "photos"
  role   = aws_iam_role.runs.id
  policy = data.aws_iam_policy_document.photos.json
}

# --- When to raise the alarm ----------------------------------------------------------------------------------------------

resource "aws_sns_topic" "alarms" {
  name = "smileos-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.email
}

resource "aws_budgets_budget" "month" {
  name         = "smileos"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  # Credits would hide what's being spent until they're gone.
  cost_types {
    include_credit = false
    include_refund = false
  }
  dynamic "notification" {
    for_each = { 50 = "ACTUAL", 100 = "FORECASTED" }
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.key
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value
      subscriber_email_addresses = [var.email]
    }
  }
}

output "github_role" { value = aws_iam_role.github.arn }
