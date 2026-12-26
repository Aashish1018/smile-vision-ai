#!/usr/bin/env bash
# Gets an AWS account ready, once. Run it in CloudShell (docs/deploy.md), where you're signed in already, so no key is ever
# made. It creates roles, a budget and a bucket for Terraform's notes. None of that costs anything, and nothing runs yet.
# Running it again changes nothing that's there.
set -euo pipefail
cd "$(dirname "$0")/.."

REPO=${REPO:-Aashish1018/smile-vision-ai}
REGION=${REGION:-ap-southeast-1} # Singapore, next to the database
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
STATE=smileos-state-$ACCOUNT
EMAIL=${EMAIL:-}
[[ -n $EMAIL ]] || read -rp "Which email should hear about costs and errors? " EMAIL

printf '\n\033[1m1 of 3  A private bucket for Terraform'"'"'s notes\033[0m\n'
if ! aws s3api head-bucket --bucket "$STATE" 2>/dev/null; then
  where=(--create-bucket-configuration "LocationConstraint=$REGION")
  [[ $REGION != us-east-1 ]] || where=()
  aws s3api create-bucket --bucket "$STATE" --region "$REGION" "${where[@]}" >/dev/null
fi
aws s3api put-public-access-block --bucket "$STATE" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket "$STATE" --versioning-configuration Status=Enabled

printf '\n\033[1m2 of 3  Terraform\033[0m\n'
VERSION=1.17.3
BIN=$(mktemp -d) # CloudShell keeps only 1 GB of your home, and this is bigger
export TF_DATA_DIR=$BIN/data PATH=$BIN:$PATH
(
  cd "$BIN"
  curl -fsSO "https://releases.hashicorp.com/terraform/$VERSION/terraform_${VERSION}_linux_amd64.zip"
  curl -fsS "https://releases.hashicorp.com/terraform/$VERSION/terraform_${VERSION}_SHA256SUMS" | grep linux_amd64.zip | sha256sum -c --quiet
  unzip -q "terraform_${VERSION}_linux_amd64.zip"
)

printf '\n\033[1m3 of 3  Who may do what\033[0m\n'
cd infra/account
terraform init -input=false -backend-config="bucket=$STATE" -backend-config="region=$REGION" >/dev/null
terraform apply -input=false -var "region=$REGION" -var "repository=$REPO" -var "email=$EMAIL"

printf '\n\033[1mAWS is ready. Copy these two lines into the setup page:\033[0m\n'
printf '  AWS_ROLE    %s\n  AWS_REGION  %s\n' "$(terraform output -raw github_role)" "$REGION"
printf 'AWS sent an email to %s. Confirm it, or alarms go nowhere.\n' "$EMAIL"
