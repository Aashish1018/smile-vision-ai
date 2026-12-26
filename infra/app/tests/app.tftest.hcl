# Runs without an account: `terraform test`. It holds the promises that this folder makes.

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
}

variables {
  region = "ap-southeast-1"
}

run "asleep_nothing_runs" {
  command = plan
  variables { awake = false }

  assert {
    condition     = length(aws_ecs_express_gateway_service.app) == 0
    error_message = "Something still costs money while it's off."
  }
  assert {
    condition     = one(aws_s3_bucket_lifecycle_configuration.photos.rule).expiration[0].days == 30
    error_message = "Photos have to go after 30 days, even while the app is off."
  }
  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.photos.block_public_acls, aws_s3_bucket_public_access_block.photos.block_public_policy,
      aws_s3_bucket_public_access_block.photos.ignore_public_acls, aws_s3_bucket_public_access_block.photos.restrict_public_buckets,
    ])
    error_message = "Photos are private."
  }
}

run "awake_there_is_exactly_one" {
  command = plan
  variables {
    awake     = true
    image_tag = "abc"
  }

  assert {
    condition = (
      one(aws_ecs_express_gateway_service.app[0].scaling_target).min_task_count == 1 &&
      one(aws_ecs_express_gateway_service.app[0].scaling_target).max_task_count == 1
    )
    error_message = "Limits and relays are in memory, so there can only be one."
  }
  assert {
    condition     = length([for e in aws_ecs_express_gateway_service.app[0].primary_container[0].environment : e if e.name == "VISITORS" && e.value == "own"]) == 1
    error_message = "Online, a visitor sees nobody else's photos."
  }
}
