# Putting SmileOS online

The site is on Vercel, the API on Google Cloud Run, and the database at Neon. All three sleep when nobody is around, and have
a free tier that a demo stays inside. The code for it is all here, and what's left are accounts and keys. It takes about half an
hour, and most of that is waiting.

```
browser ──► Vercel (the page)
   ├──────► Cloud Run (services/api) ──► Neon (Postgres, pgvector, photos)
   │                 └──► the AI that the visitor picked, or yours
   └──────► localhost:11434, if they use the Ollama on their own computer
```

## 1. The database (Neon)

1. Make an account at [neon.com](https://neon.com) and a project in **AWS Asia Pacific (Singapore)**, Postgres 17.
2. Press **Connect** and copy the connection string. It starts with `postgresql://`. Paste it as it is in step 2.

## 2. The API (Google Cloud Run)

1. Pick or make a project at [console.cloud.google.com](https://console.cloud.google.com), with billing switched on. Set a
   [budget alert](https://console.cloud.google.com/billing/budgets) while you're there.
2. Open [Cloud Shell](https://shell.cloud.google.com) and paste this. It asks for the connection string, and for an AI key if
   you want to give visitors a few free scans a day:

   ```bash
   gcloud config set project YOUR-PROJECT-ID
   git clone https://github.com/Aashish1018/smile-vision-ai && cd smile-vision-ai
   bash deploy/google-cloud.sh
   ```
3. It ends by printing three variables for GitHub and one for Vercel. Add the three under
   [Settings › Actions › Variables](https://github.com/Aashish1018/smile-vision-ai/settings/variables/actions).
4. Start [Deploy the API](https://github.com/Aashish1018/smile-vision-ai/actions/workflows/deploy.yml) with **Run workflow**.
   When it's green, the API is up. From then on every merge that changes the API deploys it.

## 3. The site (Vercel)

1. In the project's settings, under **Environment Variables**, add `VITE_API_URL` with the address that the script printed, for
   Production.
2. Under **Deployments**, redeploy the newest one. Scans, plans and the chat now work on the site.

## Is it working?

- `https://<the address from the script>/api/clinics` lists two demo clinics. The first answer after a quiet time takes 10 to 30 seconds.
- Scan a smile, press "Draft my plan", switch to **Dentist** and approve it.
- Open the site in a private window. It must not show that scan.

## Which AI

| | What it needs | Who pays |
|---|---|---|
| The visitor's own key | Nothing from you. Google, OpenAI, Anthropic or OpenRouter, on the scan page | They do |
| The visitor's own computer | [Ollama](https://ollama.com) with a model that sees, started with `OLLAMA_ORIGINS=https://<your site> ollama serve`. The page shows this line too. Chrome or Firefox: Safari doesn't let a site reach the computer it runs on | Nobody |
| Yours | The AI key you gave the script. `AI_PROVIDER` (`google`) and `AI_CALLS_A_DAY` (40, for all visitors together) are GitHub variables | You do |

A scan is one call, a plan another, and so is each question. Without any AI, a scan still measures the teeth, and the try-on
works.

## Changing something later

- **A key or the database:** run the script again, type only what's new, and run the workflow again.
- **Back to an older version:** Cloud Run › smileos-api › Revisions › send the traffic to the one before.
- **Everything off:** `gcloud run services delete smileos-api --region asia-southeast1`, and remove `VITE_API_URL` at Vercel.
- **Another address for the site:** set `SITE_URL` in the GitHub variables (`https://...`, without a slash at the end) and run
  the workflow. The API only answers pages from there.

## On a server of your own

One machine with Docker, 2 GB of memory, and a domain that points at it. The certificate comes by itself:

```bash
cp deploy/.env.example deploy/.env        # fill it in
docker compose -f deploy/compose.yaml up -d --build
```

## On your own computer

`docker compose up --build`, and it uses the Ollama that runs there. See the [README](../README.md#quickstart).
