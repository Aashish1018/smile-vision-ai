# Putting SmileOS online

There are two sites, on purpose:

| | Where | Awake | Costs |
|---|---|---|---|
| **The landing page and the try-on** | [Vercel](https://smile-vision-ai.vercel.app) | Always | Nothing |
| **Everything**, with scans, plans and the chat | AWS, at an address of its own | When you switch it on | About $0.07 an hour, from the free credits |

Vercel's free plan allows a limited number of deployments a day, and refuses the rest with "Deployment rate limited". So only
`main` deploys: `apps/web/vercel.json` switches every other branch off. The `vercel.json` in the root switches off any project
that's connected to the whole repository by mistake.

```
browser ──► AWS load balancer ──► ECS Fargate, one container (page + API)
                                     ├──► S3 (photos, deleted after 30 days by the bucket itself)
                                     ├──► Neon (Postgres and pgvector)
                                     └──► the AI that the visitor picked, or yours
```

Everything on AWS is described in `infra/`, so it can be removed and put back with a button. It takes about half an hour the
first time, and most of that is waiting. **`python3 deploy/setup.py`** opens a page on your computer that leads through these
steps and puts each key where it belongs.

## 1. The database (Neon)

1. Make an account at [neon.com](https://neon.com) and a project in **AWS Asia Pacific (Singapore)**, Postgres 17. It's free and
   stays when AWS is off.
2. Press **Connect** and copy the connection string. It starts with `postgresql://`. It goes into the GitHub secret
   `DATABASE_URL`.

## 2. AWS

1. Sign up at [aws.amazon.com](https://aws.amazon.com/free) with **Sign up for AWS (advanced)**, and pick the **Free plan**. The
   other sign-up doesn't let you choose a region or roles. The Free plan starts with $100 of credits and can't charge you. After six months, or
   when the credits are gone, the account closes unless you upgrade it. So open it when you need it.
2. Open [CloudShell](https://ap-southeast-1.console.aws.amazon.com/cloudshell/home?region=ap-southeast-1) and paste this. It shows
   what it's about to make, and you say yes:

   ```bash
   git clone https://github.com/Aashish1018/smile-vision-ai && bash smile-vision-ai/deploy/aws.sh
   ```
3. It ends with two lines, `AWS_ROLE` and `AWS_REGION`. They go into
   [GitHub's variables](https://github.com/Aashish1018/smile-vision-ai/settings/variables/actions). Neither is a secret.

## 3. On and off

[AWS, on and off](https://github.com/Aashish1018/smile-vision-ai/actions/workflows/aws.yml) › **Run workflow** › **on**. After ten to
fifteen minutes the run's page shows the address. **Off** removes the service and its load balancer. It also goes to sleep at
midnight in India by itself.

What stays while it's off: the photos (until they're 30 days old), the last three images, and the secrets. That's a few cents a
month.

## Is it working?

The workflow only turns green when the page and the database answer. To see it for yourself:

- Scan a smile, press "Draft my plan", switch to **Dentist** and approve it.
- Open the address in a private window. It must not show that scan.

## Which AI

| | What it needs | Who pays |
|---|---|---|
| The visitor's own key | Nothing from you. Google, OpenAI, Anthropic or OpenRouter, on the scan page | They do |
| The visitor's own computer | [Ollama](https://ollama.com) with a model that sees, started with `OLLAMA_ORIGINS=https://<your site> ollama serve`. The page shows this line too. Chrome or Firefox: Safari doesn't let a site reach the computer it runs on | Nobody |
| Yours | The GitHub secret `AI_KEY`. `AI_PROVIDER` (`google`) and `AI_CALLS_A_DAY` (40, for all visitors together) are variables | You do |

A scan is one call, a plan another, and so is each question. Without any AI, a scan still measures the teeth, and the try-on
works.

## Changing something later

- **A key or the database:** change the secret in GitHub and switch it on again.
- **What would change?** Run the workflow with **plan**. It changes nothing.
- **Everything gone, for good:** switch it off, empty the buckets, then `terraform destroy` in `infra/app` and `infra/account`. Or
  close the account.

## On a server of your own

One machine with Docker, 2 GB of memory, and a domain that points at it. The certificate comes by itself:

```bash
cp deploy/.env.example deploy/.env        # fill it in
docker compose -f deploy/compose.yaml up -d --build
```

## On your own computer

`docker compose up --build`, and it uses the Ollama that runs there. See the [README](../README.md#quickstart).
