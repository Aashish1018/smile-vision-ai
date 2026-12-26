#!/usr/bin/env bash
# Gets a Google Cloud project ready for the API, once. Run it in Cloud Shell (docs/deploy.md), where you're signed in already.
# Running it again changes nothing that's there, except the keys that you type in anew.
set -euo pipefail

REPO=${REPO:-Aashish1018/smile-vision-ai}
REGION=${REGION:-asia-southeast1} # Singapore, next to the database
PROJECT=${PROJECT:-$(gcloud config get-value project 2>/dev/null)}
[[ -n $PROJECT ]] || { echo "Pick a project first: gcloud config set project YOUR-PROJECT-ID"; exit 1; }
gcloud config set project "$PROJECT" --quiet 2>/dev/null
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')

step() { printf '\n\033[1m%s\033[0m\n' "$1"; }
there() { "$@" >/dev/null 2>&1; }

step "1 of 5  Switching on what we need in $PROJECT"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com

step "2 of 5  A place for the images, which keeps the last three"
there gcloud artifacts repositories describe smileos --location="$REGION" ||
  gcloud artifacts repositories create smileos --location="$REGION" --repository-format=docker
RULES=$(mktemp)
cat > "$RULES" <<'JSON'
[{"name": "old", "action": {"type": "Delete"}, "condition": {"tagState": "any"}},
 {"name": "last", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}}]
JSON
gcloud artifacts repositories set-cleanup-policies smileos --location="$REGION" --policy="$RULES" --no-dry-run >/dev/null

step "3 of 5  Two accounts: one that the API runs as, one that GitHub deploys with"
RUNS=smileos-api@$PROJECT.iam.gserviceaccount.com
DEPLOYS=smileos-deploy@$PROJECT.iam.gserviceaccount.com
for name in smileos-api smileos-deploy; do
  there gcloud iam service-accounts describe "$name@$PROJECT.iam.gserviceaccount.com" || gcloud iam service-accounts create "$name"
done
sleep 5 # a new account takes a moment to be known everywhere
for role in run.admin artifactregistry.writer secretmanager.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOYS" --role="roles/$role" --condition=None >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "$RUNS" --member="serviceAccount:$DEPLOYS" --role=roles/iam.serviceAccountUser >/dev/null

step "4 of 5  Trusting GitHub, but only the main branch of $REPO"
there gcloud iam workload-identity-pools describe github --location=global ||
  gcloud iam workload-identity-pools create github --location=global
there gcloud iam workload-identity-pools providers describe smileos --location=global --workload-identity-pool=github ||
  gcloud iam workload-identity-pools providers create-oidc smileos --location=global --workload-identity-pool=github \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYS" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO" >/dev/null

step "5 of 5  Your keys. They go to Google's Secret Manager and nowhere else, and you won't see them while you paste"
keep() { # name, value
  there gcloud secrets describe "$1" || gcloud secrets create "$1" --replication-policy=automatic
  printf %s "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
}
readable() {
  gcloud secrets add-iam-policy-binding "$1" --member="serviceAccount:$RUNS" --role=roles/secretmanager.secretAccessor >/dev/null
}
read -rsp "Neon's connection string (postgresql://...), or Enter to keep the last one: " database; echo
[[ -z $database || $database == postgres* ]] || { echo "That doesn't start with postgresql://"; exit 1; }
[[ -z $database ]] || keep smileos-database-url "$database"
there gcloud secrets versions describe latest --secret=smileos-database-url || { echo "It needs a database."; exit 1; }
readable smileos-database-url
read -rsp "An AI key that visitors may use for free, or Enter for none (they can bring their own): " ai; echo
[[ -z $ai ]] || keep smileos-ai-key "$ai"
there gcloud secrets describe smileos-ai-key && readable smileos-ai-key
there gcloud secrets versions describe latest --secret=smileos-jwt-secret || keep smileos-jwt-secret "$(openssl rand -hex 32)"
readable smileos-jwt-secret

IDENTITY=projects/$NUMBER/locations/global/workloadIdentityPools/github/providers/smileos
URL=https://smileos-api-$NUMBER.$REGION.run.app
step "Google is ready. Two things are left"
echo "1. In GitHub, https://github.com/$REPO/settings/variables/actions, add these three variables:"
printf '     %-13s %s\n' GCP_PROJECT "$PROJECT" GCP_REGION "$REGION" GCP_IDENTITY "$IDENTITY"
echo "   Then start it: https://github.com/$REPO/actions/workflows/deploy.yml, \"Run workflow\". It takes about ten minutes."
echo "2. In Vercel, project settings, Environment Variables, add this one and redeploy:"
printf '     %-13s %s\n' VITE_API_URL "$URL"
