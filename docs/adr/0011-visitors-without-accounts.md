# 11. Visitors have no account, and online they see only themselves

**Status:** accepted

## Context
Trying SmileOS shouldn't start with a form. On your own computer that was easy: every browser makes up an id, and whoever opens
the clinic's side sees every scan. On the internet, strangers would then see each other's photos, so the server refused to
start in production, and the website had none.

## Decision
- **A visitor is a random id.** The browser makes it up, keeps it, and trades it for a token that lasts eight hours
  (`POST /api/auth/visitor`). Knowing the id is being that visitor, so it has to be long.
- **Online, the clinic's side is about yourself** (`VISITORS=own`). You can still play both sides: scan as a patient, then stamp
  your own plan as the dentist. The token says whose scans they are, and one rule in `services/scans.py` applies it to reading,
  the queue, the review and the numbers. `VISITORS=shared` is the old way, and the server won't start in production with it.
- **Photos leave by themselves.** After 30 days a scan is deleted with its photos and its plan (`KEEP_PHOTOS_DAYS`).
- **Photos can live in the database** (`PHOTOS_IN=database`), because a server that sleeps when nobody is around keeps no disk.
- **The free AI has an end every day** (`AI_CALLS_A_DAY`), for everybody together. A visitor's own key has none, and neither has
  the AI on a visitor's own computer: the page passes the questions on to it (`llm/relay.py`), so nobody opens their computer
  to the internet.

## What was considered
- **Real accounts** for everyone. It's what a real clinic needs, and tokens from an outside sign-in provider are accepted
  already (`SUPABASE_URL`). For looking around it's a wall.
- **An S3 bucket** for the photos. One more account to make and one more key to keep. They're a few hundred KB each and go
  after a month, so Postgres is fine. The next step if that changes is a third `ObjectStore`. ([ADR 15](0015-aws-that-sleeps.md)
  took that step: on AWS the account and its role are there anyway, and a server that's off can't delete anything.)

## Consequences
- Somebody who clears their browser's storage has lost their scans. They're still deleted after 30 days.
- A clinician with a real account would see all the scans sent to their clinic, those of visitors too. So real accounts need
  the consent of [step 19](../ROADMAP.md) first. Until then the server won't start in production with both.
- Limits and relay lines are counted in memory, so there's one instance. More need Redis.
