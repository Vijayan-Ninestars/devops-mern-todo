# CI/CD with Email Notifications: Implementation Guide

For this repository (React + Vite, Node/Express, **PostgreSQL**, Docker, AWS EC2), with
**GitHub Actions** and an equivalent **GitLab CI/CD** pipeline.

> **Database note.** Your prompt says MongoDB, but this project uses PostgreSQL (`pg`, `database/schema.sql`).
> The integration stage therefore starts a **Postgres** service container. If you later move to MongoDB, only
> the `services:` block of the integration job changes (use the `mongo:7` image and a `MONGODB_URI`).

> **Status.** The Node email utility, the 8 templates, the report generator, the Jest/Vitest JUnit output and the
> shell scripts were run and tested locally. The workflow YAML passes `actionlint`. The GitHub and GitLab
> pipelines themselves have **not been run on real runners yet**, so do the first run on a `staging` branch
> or a test project (section 12).

---

## 1. What you get (deliverables map)

| # | Deliverable | Where |
|---|---|---|
| 1 | GitHub Actions YAML (staging + production + reusable CI/CD) | `.github/workflows/staging.yml`, `production.yml`, `_ci.yml`, `_cd.yml` |
| 2 | GitLab CI/CD YAML | `.gitlab-ci.yml` |
| 3 | SMTP configuration guide | section 4 |
| 4 | GitHub Secrets configuration | section 5 |
| 5 | GitLab CI/CD Variables | section 6 |
| 6 | Node.js email notification utility | `scripts/notify/send-email.js` and `scripts/notify/lib/*` |
| 7 | HTML email templates (8) | `scripts/notify/templates/*.html` |
| 8 | Automated test report (**Excel**, HTML, JUnit XML, JSON) | `scripts/reports/generate-test-report.js`, `scripts/reports/excel-report.js` |
| 9 | Docker build and push | `_cd.yml` jobs `image-build`, `image-push`; GitLab `image-build`, `image-push` |
| 10 | AWS EC2 deployment | `scripts/deploy/*.sh`, `_cd.yml` job `deploy` |
| 11 | Error handling and rollback | section 10 |
| 12 | Implementation guide with commands | this document |

## 2. Folder structure

```
.
├── .github/
│   ├── actions/notify/action.yml        # composite action: "send one email"
│   └── workflows/
│       ├── ci.yml                       # pull-request checks only (no emails, no deploy)
│       ├── staging.yml                  # push to staging  -> CI -> CD (staging)
│       ├── production.yml               # push to main     -> CI -> approval -> CD (production)
│       ├── _ci.yml                      # reusable CI  (+ one email per stage)
│       └── _cd.yml                      # reusable CD  (+ emails, rollback)
├── .gitlab-ci.yml                       # same pipeline for GitLab
├── scripts/
│   ├── notify/
│   │   ├── send-email.js                # CLI: renders a template and sends it (nodemailer)
│   │   ├── gitlab-notify.sh             # GitLab wrapper used in after_script
│   │   ├── preview.js                   # renders all 8 templates locally, sends nothing
│   │   ├── package.json / package-lock.json   # nodemailer, fast-xml-parser
│   │   ├── lib/  context.js render.js format.js templates.js
│   │   └── templates/  layout.html + 8 body templates
│   ├── reports/generate-test-report.js  # JUnit XML  ->  Excel + HTML + summary.json + merged JUnit
│   ├── reports/excel-report.js          # builds test-report.xlsx (Summary / Test Cases / Failed Tests)
│   └── deploy/
│       ├── setup-ssh.sh                 # key + known_hosts on the runner
│       ├── run-remote.sh                # runs a script on the server over SSH (secrets via stdin)
│       ├── deploy.sh                    # runs ON the server: .env, pull, up, health check
│       └── rollback.sh                  # runs ON the server: previous version back
├── sonar-project.properties             # SonarQube settings (optional stage)
├── docker-compose.prod.yml              # server stack (db + app); image comes from IMAGE_REPO:IMAGE_TAG
└── apps/api, apps/web, database/schema.sql, Dockerfile ...
```

Changed files in the existing app: `apps/api/package.json` (scripts `test:unit`, `test:integration`, dev-dependency
`jest-junit`), `docker-compose.prod.yml` (`image:` now uses `IMAGE_REPO`), `.gitignore`, and the old
`.github/workflows/cd.yml` was **removed** (replaced by `production.yml`). The old `ci.yml` now only runs on pull requests.

## 3. How everything works together

```
git push staging  ──► staging.yml                       git push main ──► production.yml
                         │                                                 │
        ┌────────────────┴───────── _ci.yml ───────────────────────────────┘
        │  start ─► install ─► build ┐
        │              ├─► unit ─────┼─► quality(Sonar) ─┐
        │              └─► integration ─────────────────┼─► report (always) ─► test-report email + Excel and HTML attachments
        │   (each stage mails its own result, red or green)
        ▼  all green?
     _cd.yml:  cd-start ─► image-build ─► image-push ─► deploy ──► health check ──► success email
                                                         │   (production: waits for manual approval first)
                                                         └─ unhealthy ─► automatic rollback ─► rollback + failure emails
```

1. **CI** proves the code is healthy (build, unit, integration, quality) and produces JUnit XML.
2. The **report** job always runs, merges the XML into one HTML report and e-mails it with the HTML attached.
3. If CI fails, the **CD** workflow never starts (`needs: ci`).
4. **CD** builds the Docker image once, pushes it to the registry, deploys the *same* image over SSH, checks `/health`,
   and rolls back if the new version is unhealthy.
5. **Emails** are sent by the same Node script from every stage, so the look and the rules are identical everywhere.

### Emails you receive (one per event, no duplicates)

| Event | Template | When |
|---|---|---|
| CI pipeline started | `ci-started` | start of CI |
| Dependency installation completed | `build-success` / `build-failure` | end of `install` |
| Build success or failure | `build-success` / `build-failure` | end of `build` |
| Unit tests completed | `build-success` / `build-failure` | end of `unit`; **the email lists every unit test case and attaches `unit-test-report.xlsx`** |
| Integration tests completed | `build-success` / `build-failure` | end of `integration`; **lists every integration test case and attaches `integration-test-report.xlsx`** |
| Code quality (SonarQube) completed | `build-success` / `build-failure` | end of `quality` (skipped silently if `SONAR_TOKEN` is not set) |
| Test execution report | `test-report` | end of CI, always; **Excel (.xlsx) and HTML attached** |
| Deployment started | `cd-started` | start of CD (mentions the approval for production) |
| Docker image build / push completed | `build-success` / `build-failure` | end of `image-build`, `image-push` |
| AWS EC2 deployment started | `cd-started` | first step of `deploy` (after approval) |
| Deployment successful / failed | `deploy-success` / `deploy-failure` | end of `deploy` |
| Rollback completed (or failed) | `rollback` | only when a deploy failed |

**How duplicates are avoided**

* Each stage sends **exactly one** email from the **last step** of its job (`if: failure() || (success() && inputs.stage_emails)`).
* The start and rollback emails are separate events with their own template, not repeats.
* `inputs.stage_emails: false` switches off *success* mails of the middle stages if the team finds six mails too many.
  Failures are always sent.
* Cancelled runs send nothing (`success() || failure()` excludes cancelled).
* All emails of one run share a `References` header, so Gmail/Outlook put them in **one conversation**.
* A re-run adds "(attempt N)" to the subject so you can tell it apart.

## 4. SMTP configuration

The script uses these environment variables. In pipelines they come from secrets or variables, **never** from the repo.

| Variable | Example | Meaning |
|---|---|---|
| `MAIL_HOST` | `smtp.gmail.com` | SMTP server |
| `MAIL_PORT` | `587` | 465 = implicit TLS, 587 = STARTTLS (TLS is required) |
| `MAIL_USERNAME` | `ci-bot@company.com` | SMTP login |
| `MAIL_PASSWORD` | *(app password)* | SMTP password |
| `MAIL_FROM` | `CI/CD <ci-bot@company.com>` | sender shown to readers |
| `MAIL_TO` | `team@company.com, lead@company.com` | recipients, comma or `;` separated |
| `MAIL_CC` | `manager@company.com` | copy recipients (optional) |

Optional: `MAIL_SECURE=true|false` (default: true only for port 465), `MAIL_REQUIRE_TLS=false` (only for a trusted internal relay),
`NOTIFY_STRICT=true` (make the pipeline fail when the email fails; default is to warn only).

**Gmail**: turn on 2-Step Verification, then create an **App password** (Google Account > Security > App passwords).
Use host `smtp.gmail.com`, port `587`, username = the Gmail address, password = the 16-character app password.
**Company SMTP / Microsoft 365**: ask IT for host, port, and a service account with SMTP AUTH enabled
(Microsoft 365: `smtp.office365.com`, port `587`). **AWS SES** also works (SMTP credentials, port `587`).

Use a dedicated mailbox, not a person's own account.

Test your SMTP settings from your laptop (sends one real email):

```bash
cd scripts/notify
npm ci
MAIL_HOST=smtp.gmail.com MAIL_PORT=587 MAIL_USERNAME=ci-bot@company.com MAIL_PASSWORD='app-password' \
MAIL_FROM='CI/CD <ci-bot@company.com>' MAIL_TO=you@company.com \
NOTIFY_TEMPLATE=ci-started NOTIFY_STAGE='SMTP test' NOTIFY_PROJECT=demo node send-email.js
```

## 5. GitHub: secrets, variables, environments

### 5.1 Repository secrets (Settings > Secrets and variables > Actions > Secrets)

| Name | Value |
|---|---|
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM` | SMTP settings (section 4) |
| `STAGING_MAIL_TO`, `STAGING_MAIL_CC` | recipients of staging emails |
| `PRODUCTION_MAIL_TO`, `PRODUCTION_MAIL_CC` | recipients of production emails |
| `SONAR_TOKEN`, `SONAR_HOST_URL` | optional: enables the SonarQube stage |

> Your prompt names `MAIL_TO`/`MAIL_CC`. They are split into `STAGING_` and `PRODUCTION_` versions so that the two
> environments can have separate recipients (requirement "separate staging and production email configurations").

### 5.2 Environment secrets and variables (Settings > Environments)

Create two environments, `staging` and `production`, and give **each** its own values for:

| Type | Name | staging example | production example |
|---|---|---|---|
| secret | `SSH_HOST` | staging server IP/DNS | production server IP/DNS |
| secret | `SSH_USER` | `deploy` | `deploy` |
| secret | `SSH_PRIVATE_KEY` | private key of the staging deploy key | private key of the production deploy key |
| secret | `SSH_KNOWN_HOSTS` | optional, output of `ssh-keyscan -H <host>` | same |
| secret | `DB_PASSWORD` | strong password | a different strong password |
| secret | `DB_USER` | optional (default `postgres`) | optional |
| variable | `PORT` | `5001` | `5000` |
| variable | `DB_NAME` | `todo_db` | `todo_db` |
| variable | `APP_URL` | `http://<staging-ip>:5001` | `http://<prod-ip>:5000` |

The `production` environment also needs **protection rules**:

* **Required reviewers**: this is the manual approval. The `deploy` job pauses until a reviewer approves it.
* **Deployment branches: selected branches > `main`** so production can only deploy from `main`.

### 5.3 Commands (GitHub CLI)

```bash
gh auth login
# repository secrets
gh secret set MAIL_HOST --body smtp.gmail.com
gh secret set MAIL_PORT --body 587
gh secret set MAIL_USERNAME --body ci-bot@company.com
gh secret set MAIL_PASSWORD                       # prompts, so the value is not stored in shell history
gh secret set MAIL_FROM --body 'CI/CD <ci-bot@company.com>'
gh secret set STAGING_MAIL_TO --body 'dev-team@company.com'
gh secret set PRODUCTION_MAIL_TO --body 'dev-team@company.com, ops@company.com'
gh secret set PRODUCTION_MAIL_CC --body 'manager@company.com'

# environments
gh api -X PUT repos/OWNER/REPO/environments/staging
gh api -X PUT repos/OWNER/REPO/environments/production --input - <<'JSON'
{ "reviewers": [ { "type": "User", "id": 1234567 } ],
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
gh api repos/OWNER/REPO/environments/production/deployment-branch-policies -f name=main
# (user id: gh api users/<login> --jq .id)

# environment secrets and variables
gh secret set SSH_HOST --env staging --body 203.0.113.10
gh secret set SSH_USER --env staging --body deploy
gh secret set SSH_PRIVATE_KEY --env staging < ~/.ssh/todo_staging_deploy
gh secret set DB_PASSWORD --env staging
gh variable set PORT --env staging --body 5001
gh variable set DB_NAME --env staging --body todo_db
gh variable set APP_URL --env staging --body http://203.0.113.10:5001
# repeat with --env production
```

Protect the branches too (Settings > Branches): `main` and `staging` require a pull request and the status checks from `ci.yml`.

## 6. GitLab: CI/CD variables

Settings > CI/CD > Variables (mark passwords as **Masked** and, where possible, **Protected**):

| Variable | Scope | Notes |
|---|---|---|
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM` | all | `MAIL_PASSWORD`: Masked |
| `STAGING_MAIL_TO`, `STAGING_MAIL_CC`, `PRODUCTION_MAIL_TO`, `PRODUCTION_MAIL_CC` | all | recipients per environment |
| `SSH_HOST`, `SSH_USER`, `DB_PASSWORD` | environment scope `staging` and `production` (two entries each) | different values per environment |
| `SSH_PRIVATE_KEY` | scope `staging` / `production` | type **Variable** (key text) |
| `SSH_KNOWN_HOSTS` | scope `staging` / `production` | optional |
| `DB_USER`, `DB_NAME`, `PORT`, `APP_URL` | scope `staging` / `production` | `PORT` 5001 / 5000 |
| `SONAR_TOKEN`, `SONAR_HOST_URL` | all | optional, enables the quality job |

Also: **protect `main`** (Settings > Repository > Protected branches) and **protect the `production` environment**
(Settings > CI/CD > Protected environments, choose approvers). `deploy-production` is a `when: manual` job, so
the pipeline waits until an allowed person presses Run. That is the manual approval.

GitLab's built-in container registry is used (`$CI_REGISTRY_IMAGE`); the deploy job logs the server in with the job token for
the pull. The GitLab runner must allow Docker-in-Docker (a runner with `privileged = true`).

## 7. Prepare the AWS EC2 servers (one time per server)

```bash
# on the EC2 instance (Ubuntu), as a sudo user
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 curl
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy                 # lets "deploy" run docker without sudo
sudo mkdir -p /opt/todo /opt/todo-staging
sudo chown deploy:deploy /opt/todo /opt/todo-staging

# on your laptop: a key pair used ONLY by the pipeline
ssh-keygen -t ed25519 -f ~/.ssh/todo_deploy -C "ci-deploy" -N ""
ssh-copy-id -i ~/.ssh/todo_deploy.pub deploy@<server-ip>      # or paste it into /home/deploy/.ssh/authorized_keys
ssh-keyscan -H <server-ip>                                    # output -> secret SSH_KNOWN_HOSTS (recommended)
```

* Open the security group: port **22** only to your needs (see section 11), the app port (**5000** production, **5001** staging) to your users.
* The database has **no published port** (`docker-compose.prod.yml`); it is reachable only from the app container.
* Production and staging may share one server: they use different folders (`/opt/todo`, `/opt/todo-staging`), so Docker Compose keeps their
  containers and volumes separate, and different `PORT`s.

## 8. Step-by-step: GitHub Actions

1. Commit everything on a branch and open a pull request into `main` (the old `ci.yml` runs as the PR check).
2. Create the `staging` branch: `git checkout -b staging && git push -u origin staging`.
3. Configure secrets, environments and variables (section 5). Prepare the staging server (section 7).
4. Push to `staging`. Open **Actions > Staging**. You should receive: CI started, install, build, unit, integration, test report (HTML attached),
   deployment started, image build, image push, EC2 deployment started, deployment successful.
5. Open a pull request `staging` > `main` and merge it. **Actions > Production** runs CI, then the `deploy` job shows
   **"Waiting for review"**. A reviewer opens the run, clicks **Review deployments > Approve**, and the deployment continues.
6. To test a failure: add a failing test and push to `staging`; you get a red unit-test email with the log tail and the red test report, and CD is skipped.
7. To test the rollback (do this on staging only): push a commit that makes the app crash on start, for example `throw new Error('test')` at the top of
   `apps/api/src/server.js`. The health check fails, the previous image is started again, and you receive the rollback email and the failure email.
   (It needs at least one earlier successful deploy, otherwise there is no previous version to go back to.)

Useful commands:

```bash
gh workflow run staging.yml --ref staging      # run staging by hand
gh run list --workflow production.yml          # list runs
gh run watch                                   # follow a run
gh run view <id> --log-failed                  # only the failing step's log
```

## 9. Step-by-step: GitLab CI/CD

1. Create the project and push the repository (`git remote add gitlab <url> && git push gitlab main staging`).
2. Add the variables (section 6), protect `main`, protect the `production` environment, and make sure a Docker-capable runner is available.
3. Push to `staging`. The pipeline runs `ci-started`, `install`, `build`, `unit-tests`, `integration-tests`, `sonarqube` (only with `SONAR_TOKEN`),
   `test-report`, `cd-started`, `image-build`, `image-push`, `deploy-staging`. The **Tests** tab of the pipeline shows the JUnit results.
4. Merge to `main`. The pipeline stops at `deploy-production` (manual). A user allowed on the protected environment clicks **Run**.
5. Merge-request pipelines run the CI jobs but send no emails and never deploy.

## 10. Error handling and rollback

| Situation | What happens |
|---|---|
| Any CI stage fails | that stage emails a **failure** mail with the last 60 log lines (secrets masked); later stages are skipped; the report email is red; CD does not start |
| Tests fail | the `test-report` email lists the failed test cases with their messages; the Excel attachment has one row per test case, and the HTML attachment has the full details |
| Email server is down | the script retries 3 times, then prints a warning and **does not fail** the pipeline (`NOTIFY_STRICT=true` changes that) |
| `DB_PASSWORD` is empty | `deploy.sh` stops immediately with a clear message |
| Health check fails after deploy | `rollback.sh` rewrites `IMAGE_TAG` in `/opt/.../.env` to the previous version, restarts, checks `/health` again |
| Rollback succeeds | **rollback** email (amber, "completed") plus **deployment failed** email |
| Rollback fails or there is no previous version (first deploy) | **rollback** email (red, "failed") plus the failure email; check the server |
| Two deployments at once | prevented: GitHub `concurrency` group, GitLab `resource_group` |

How the rollback knows what to restore: `deploy.sh` saves the running `IMAGE_TAG` into `.previous_tag` **before** it changes anything. Because every
image is tagged with the commit ID, the old image is still on the server and starting it is quick.

Manual rollback on the server at any time:

```bash
cd /opt/todo
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=<older-commit-tag>/' .env
docker compose up -d
```

(Database schema changes are **not** reverted by an image rollback. Keep schema changes backward compatible.)

## 11. Security notes

* **No credentials in the repo.** SMTP, SSH keys and DB passwords exist only in GitHub/GitLab secrets.
* **Secrets are masked in emails.** `scripts/notify/lib/format.js` removes the *value* of every variable whose name contains PASSWORD, TOKEN, SECRET, KEY,
  etc., private-key blocks, GitHub and AWS key shapes, and `password=...` pairs from log tails and messages.
  The emails contain no secrets: only the branch, commit, run link, versions and an optional application URL.
* **No injection through commit messages.** Values reach scripts through `env:`, never pasted into `run:` text, and the template engine
  never re-scans inserted text.
* **SSH hardening.** `StrictHostKeyChecking=yes` with a pinned `SSH_KNOWN_HOSTS`; a dedicated `deploy` user without sudo; one key per environment;
  secrets are sent to the server through **stdin** (not on the command line, so not visible in `ps`).
* **Production only from `main`.** Three layers: the workflow trigger (`push: main`), a guard step in `_cd.yml` that fails otherwise, and the environment
  rule "deployment branches: main".
* **Least privilege.** Workflows request only `contents: read` and `packages: write` (to push the image).

### Stronger AWS authentication (optional upgrade)

SSH keys are long-lived credentials. The most secure setup uses **GitHub OIDC + AWS Systems Manager (SSM)**: no SSH port, no stored keys.
Outline (not wired in by default, because it needs IAM work in your AWS account):

1. Create an IAM OIDC provider for `token.actions.githubusercontent.com` and a role that trusts only `repo:OWNER/REPO:environment:production`.
2. Attach a policy that allows only `ssm:SendCommand` on your instance and `ssm:GetCommandInvocation`; install the SSM agent on the instance (included in Ubuntu AMIs) with an instance profile.
3. In `_cd.yml` replace the SSH steps with:

```yaml
permissions: { id-token: write, contents: read }
steps:
  - uses: aws-actions/configure-aws-credentials@v4
    with: { role-to-assume: arn:aws:iam::123456789012:role/gha-deploy, aws-region: ap-south-1 }
  - run: |
      aws ssm send-command --instance-ids i-0123456789abcdef0 --document-name AWS-RunShellScript \
        --parameters 'commands=["cd /opt/todo && bash deploy.sh"]'
```

The rest of the pipeline (emails, report, rollback logic) stays the same.

## 12. Verify locally before the first real run

```bash
# 1. Tests produce JUnit XML, then the HTML report
cd apps/api && JEST_JUNIT_OUTPUT_DIR=../../reports/unit JEST_JUNIT_OUTPUT_NAME=api-unit.xml \
  npm run test:unit -- --reporters=default --reporters=jest-junit && cd ../..
cd apps/web && npx vitest run --reporter=junit --outputFile.junit=../../reports/unit/web-unit.xml && cd ../..
cd scripts/notify && npm ci && cd ../..
node scripts/reports/generate-test-report.js --input reports --output reports/test-report
#    open reports/test-report/test-report.xlsx in Excel and test-report.html in a browser
#    (first run: cd scripts/reports && npm ci)

# 2. Render all 8 emails (sends nothing); open notify-out/*.html in a browser
cd scripts/notify && npm run preview

# 3. Lint the workflows (optional)
pip install actionlint-py && actionlint .github/workflows/*.yml
```

## 13. Every YAML section explained

### `staging.yml` / `production.yml` (callers)

| Section | Meaning |
|---|---|
| `on.push.branches` | start when someone pushes to `staging` (staging) or `main` (production); `workflow_dispatch` adds a manual **Run workflow** button |
| `concurrency` | staging cancels an older run of itself (`cancel-in-progress: true`); production queues instead and never cancels |
| `permissions` | what the automatic `GITHUB_TOKEN` may do: read code, push packages |
| `jobs.ci` / `jobs.cd` | each calls a **reusable workflow** with `uses:`; `with:` passes the inputs; `secrets: inherit` hands the repository secrets to it |
| `needs: ci` | CD waits for CI; if CI fails CD is skipped |
| `if: github.ref == 'refs/heads/main'` (production) | extra safety |

### `_ci.yml`

| Section | Meaning |
|---|---|
| `on.workflow_call.inputs` | makes the file reusable; `environment` selects recipients, `stage_emails` toggles success mails |
| `defaults.run.shell: bash` | uses bash with `pipefail`, so `cmd \| tee log` fails when `cmd` fails |
| top-level `env` | values for every job: who/what for the emails, and the SMTP settings from secrets; `MAIL_TO` picks the staging or production secret |
| job `start` | checkout + `ci-started` email |
| job `install` | installs both apps; `setup-node` caches npm; emails the result |
| job `build` | builds the React app with Vite |
| job `unit` | Jest (API) and Vitest (web) with JUnit output; uploads results and coverage as artifacts |
| job `integration` | `services.postgres` starts a temporary database with a health check; loads `schema.sql`; runs the DB tests |
| job `quality` | SonarQube scan; each step is conditional on `SONAR_TOKEN`, so it is skipped when not configured; `fetch-depth: 0` gives Sonar the full history |
| job `report` | `if: !cancelled()` so it runs even after failures; downloads JUnit artifacts, builds the HTML report, uploads it and mails it with the HTML attached |
| step `STAGE_START` | stores the start time so the email can say "took 1m 12s" |
| last step of each job | `uses: ./.github/actions/notify` with `if: failure() \|\| (success() && inputs.stage_emails)`; the template is chosen from `job.status` |

### `_cd.yml`

| Section | Meaning |
|---|---|
| `inputs.deploy_dir` | folder on the server (`/opt/todo` or `/opt/todo-staging`) |
| job `cd-start` | **guard** (production only from `main`), computes the lowercase image name and tag, sends the "deployment started" email |
| job `image-build` | builds the image with Buildx and the GitHub cache, without pushing |
| job `image-push` | logs in to GHCR with `GITHUB_TOKEN`, pushes `:<12-char-commit>` and `:<environment>` (the second tag is reused as a cache and a staging/production pointer) |
| job `deploy.environment` | binds the job to a GitHub environment: its secrets/variables, the approval gate, and the deployments page link |
| `deploy` steps | email started > set up SSH > copy compose file and schema (`scp`) > `run-remote.sh deploy.sh` (log saved) > read the previous version > **rollback** (only if deploy failed) > rollback email > success or failure email |
| `continue-on-error` on the rollback step | the job still ends red for the original deploy failure while still sending the failure email |

### `.github/actions/notify/action.yml`

A composite action: installs the notifier dependencies and runs `send-email.js` with the inputs as `NOTIFY_*` environment variables.

### `.gitlab-ci.yml`

| Section | Meaning |
|---|---|
| `stages` | order of the pipeline |
| `workflow.rules` | decides when a pipeline exists and sets the environment-specific variables (`MAIL_TO`, `DEPLOY_DIR`...) |
| `default.after_script` | runs after **every** job, even a failed one, and sends the email through `gitlab-notify.sh` |
| `.node_cache`, `.docker_job`, `.deploy` | hidden templates reused with `extends:` |
| `artifacts.paths` / `needs` | pass `node_modules`, reports and logs between jobs |
| `artifacts.reports.junit` | feeds GitLab's Tests tab |
| `services` | temporary Postgres for integration tests; Docker-in-Docker for image builds |
| `resource_group` | one deployment per environment at a time |
| `deploy-production` `when: manual` | the manual approval gate |

### Scripts

| Script | Role |
|---|---|
| `send-email.js` | builds the email from the template and variables, masks secrets, attaches files, sends with 3 retries, never fails the pipeline |
| `generate-test-report.js` | parses all JUnit XML (Jest, Vitest, others) and writes `test-report.xlsx`, `test-report.html`, `summary.json`, `junit-merged.xml` |
| `setup-ssh.sh` | writes the private key (mode 600) and `known_hosts` |
| `run-remote.sh` | sends exported variables and the chosen script to the server via stdin and runs it with `bash -s` |
| `deploy.sh` | saves the previous tag, writes `.env`, logs in, `docker compose pull/up`, health check (12 x 5 s), prune |
| `rollback.sh` | restores `.previous_tag`, restarts, health check; exit 2 when there is nothing to roll back to |

## 14. Customising

* **Add a new email**: create `templates/<name>.html`, register it in `lib/templates.js`, call it with `template: <name>`.
* **Fewer emails**: set `stage_emails: false` in `staging.yml` / `production.yml` (GitLab: `NOTIFY_STAGE_EMAILS: "false"` in a job).
* **Change the look**: edit `templates/layout.html` (table-based HTML with inline styles so it renders in Outlook and Gmail).
* **Another test report format**: any tool that writes JUnit XML into `reports/` is picked up automatically.

## 15. The Excel test report (`test-report.xlsx`)

Attached to every "Test execution report" email, together with the HTML report. It has three sheets:

| Sheet | Content |
|---|---|
| **Summary** | overall result (green or red banner), build information (project, environment, build version, branch, commit, pipeline run), totals (total, passed, failed, skipped, pass rate, duration) and a table by test type |
| **Test Cases** | **one row per test case**: `TC ID`, test type (for example "Backend (API) - Unit"), module / test group, the test case name, **Status** (green PASSED, red FAILED, amber SKIPPED), duration in seconds and the failure details. The header row is frozen and every column has a filter, so you can filter by `FAILED` or by test type |
| **Failed Tests** | only the failed test cases with the full error message and stack, or "No failed tests" when everything passed |

**The email body also lists the test cases** (a table with TC ID, type, test case, status and time; failed first; at most 60 rows, the Excel file has all of them).

Test case names come from the test files, so write clear test titles: `test('POST creates a todo', ...)` inside `describe('/api/todos', ...)`
appears as module `/api/todos` and test case `POST creates a todo`. Test types are recognised from the JUnit file names
(`api-unit.xml`, `web-unit.xml`, `api-integration.xml`).

jest-junit is configured with `JEST_JUNIT_CLASSNAME='{classname}'` (the describe block) and `JEST_JUNIT_TITLE='{title}'` (the test name), set in the workflow.

To build it locally: `cd scripts/reports && npm ci`, run the tests with JUnit output (section 12), then
`node scripts/reports/generate-test-report.js --input reports --output reports/test-report`.

### Which email carries which test cases

| Email | Test cases in the body | Excel attachment |
|---|---|---|
| Unit tests (stage email) | unit test cases only (API + web) | `unit-test-report.xlsx` |
| Integration tests (stage email) | integration test cases only | `integration-test-report.xlsx` |
| Test execution report (end of CI) | **all** test cases (unit + integration) | `test-report.xlsx` and `test-report.html` |

Each stage builds its own report with
`node scripts/reports/generate-test-report.js --input reports/unit --output reports/unit-report --name unit-test-report --title "Unit test report"`,
and the same files are kept as pipeline artifacts (`unit-test-report`, `integration-test-report`, `test-report`).
When a stage fails, its email lists all its test cases with the failed ones first and the error text of each failure.

## 16. Test cases per function, and which file passed or failed

Every report (Excel, HTML, the stage emails and the final email) shows **which function each test case checks, in which source file,
and whether it passed or failed**.

### How the tests are organised (the convention the report reads)

```js
// apps/api/tests/unit/todos.service.test.js
describe('modules/todos/todos.service.js', () => {      // 1. the SOURCE FILE under test
  describe('getById()', () => {                         // 2. the FUNCTION under test
    test('returns the todo when it exists', ...);       // 3. the TEST CASE (what is checked)
    test('throws a 404 error when the todo does not exist', ...);
  });
});
```

| Folder | What it tests | Mocks |
|---|---|---|
| `apps/api/tests/unit/` | single functions: service, repository, controller, validators, `validate()`, error handlers, `ApiError`, `ApiResponse`, `config/env.js` | the layer below (repository, database pool, service) |
| `apps/api/tests/api/` | HTTP endpoints through the real Express app (`GET /api/todos`, `POST /api/todos`, ...), health check, security headers | the repository |
| `apps/api/tests/integration/` | the real database | nothing (runs only with `RUN_DB_TESTS=true`, so in CI) |
| `apps/web/src/**/*.test.jsx` | React components (`TodoForm`, `TodoItem`, `TodoPage`) | the API |

For the web tests the source file is the component next to the test (`TodoForm.test.jsx` tests `TodoForm.jsx`) and the first
`describe` is the feature name.

When you add a function, add `describe('<function>()')` with at least one passing case and one failing/edge case under the
right file. The report then lists it automatically.

### What the report shows

| Where | What you see |
|---|---|
| Excel sheet **By Function** | one row per function: test type, source file, function, cases, passed, failed, skipped, **Result** (green PASSED / red FAILED / amber SKIPPED) |
| Excel sheet **Test Cases** | one row per test case: TC ID, type, **source file**, **function**, test case, **test file**, status, time, failure details |
| Excel sheet **Failed Tests** | the failed cases with source file, function and the full error |
| Email body: **Result by function** | functions with `passed/total` and a result badge, **failed functions first** |
| Email body: **Test cases** | each test case under its function and source file, with status |

Example: if `toggle()` in `todos.service.js` has 2 cases and one fails, the report shows `toggle()  todos.service.js  1/2  FAILED`,
and the failed case with its expected and received values.

jest-junit is configured by these settings (already in the workflows):
`JEST_JUNIT_CLASSNAME={classname}`, `JEST_JUNIT_TITLE={title}`, `JEST_JUNIT_ANCESTOR_SEPARATOR=" > "`, `JEST_JUNIT_ADD_FILE_ATTRIBUTE=true`.

## 17. Test case versions (new change = new version)

Every test case has a **permanent ID** (`TC-001`) and a **version** (`1.0`). When you change a test case, its version goes up
(`1.0` > `1.1` > `1.2`, or `2.0` for a big change) and the change is recorded. The versions are shown in the Excel report, the HTML
report and the emails.

### How it works

* `test-case-registry.json` (in the repo root, committed to git) stores, for every test case: ID, version, a **fingerprint** of the test's
  code, dates, and the history of every version (date, commit, what changed).
* `scripts/testcases/scan.js` reads all test files and fingerprints each test. Comments and spacing are ignored; a real code change
  changes the fingerprint.
* `scripts/testcases/update-registry.js` compares the code with the registry:

| Situation | What the command does |
|---|---|
| a new test case | gets the next free ID and version `1.0` |
| the code of a test changed | version `1.0` > `1.1` (minor), history entry added |
| `--major` is given | version `1.4` > `2.0` (major) |
| a test was deleted | marked `retired` (its ID is never reused), history kept |
| a test was only re-formatted or commented | nothing changes |

### Daily workflow

```bash
# 1. change or add tests, run them as usual
npm test --prefix apps/api

# 2. raise the versions of what you changed (from the repo root)
npm run testcases:update -- --note "now also checks the 404 message"      # minor bump (1.0 -> 1.1)
npm run testcases:update -- --major --note "behaviour of list() changed"  # major bump (1.4 -> 2.0)

# 3. commit the registry together with the tests
git add test-case-registry.json apps/api/tests
git commit -m "tests: update list() test (v1.1)"
```

Other commands: `npm run testcases:check` (show what is out of date, changes nothing), `npm run testcases:list` (every ID with its version),
`npm run testcases:selftest` (tests of the scanner itself).

### What you see in the reports

| Where | Version information |
|---|---|
| Excel **Test Cases** | column **Version** (`v1.1`); amber for `NEW (not versioned)` or `v1.0 (changed, not versioned)` |
| Excel **Version History** | one row per version of every test case: TC ID, version, date, commit, **what changed**, function, test case, state (CURRENT / older version / RETIRED) |
| Excel **Summary** | "All 99 test cases are versioned and up to date", or what needs updating |
| Email test case table | a `v1.1` label next to the TC ID; `v1.0*` and an amber note when a test changed but the version was not raised |
| HTML report | Version column in the test case lists |

### Making it a rule

By default CI only **warns** ("Test case versions are out of date") so nobody is blocked. To make it a rule, set
`enforce_test_versions: true` in the `with:` block of the `ci` job in `staging.yml` / `production.yml`. CI then fails
(and CD does not start) when a test case changed without `npm run testcases:update`. In GitLab, add `--strict` and remove `|| true`
in the `test-report` job.

The registry in git is the single source of truth: because it is committed, the history of every test case version is also in `git log`.
