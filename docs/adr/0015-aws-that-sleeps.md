# 15. On AWS, described in Terraform, and asleep most of the time

**Status:** accepted. It replaces the Google Cloud Run route, which never ran.

## Context
The app needs a place to run for demos. A server that's always on costs about $50 a month for a page that few people open, and
a link that's sometimes dead is worse than none.

## Decision
- **Two sites.** Vercel has the part that needs no server, always. AWS has everything, when it's switched on.
- **ECS Express Mode** on Fargate: one container, with a load balancer, a certificate and an address of its own.
- **Off means gone.** `awake = false` removes the service and the load balancer, and a nightly run does that by itself. Terraform
  puts them back the same.
- **Two folders with different powers.** The owner applies `infra/account` once: roles and a budget. GitHub applies `infra/app` and
  can hand those roles out, but can't make or change one.
- **No AWS key anywhere.** GitHub proves with a short-lived token that it's this repository's main branch. Our keys pass through Terraform as
  ephemeral values, so they aren't in its state.
- **Photos go to a private bucket that deletes them after 30 days.** The app deletes them too, but can't while it's off, and then
  we'd break a promise.
- **The page and the API are one container**, with the security headers from the file that Vercel uses.

## What was considered
- **Lambda** would sleep by itself and be free. But it gives every request at the same time a copy of its own, and our limits and the line
  to a visitor's own AI are in memory. It also takes long to wake up with the search models in it.
- **Kubernetes (EKS).** Its control plane alone costs more than everything here, to look after one container.
- **App Runner** takes no new customers.
- **A small EC2 machine** is cheaper by the hour. Then updates, the certificate and restarts are our job.
- **RDS** for the database. It can't sleep for free, and Neon can.

## Consequences
- A demo has to be switched on 15 minutes ahead.
- There's still only one container, so a deploy during a scan can lose that scan. More than one needs Redis.
- Until somebody has run it in a real account, this is only checked by `terraform validate`, tests with a made-up AWS, and a
  scan for mistakes. This line goes when that's done.
