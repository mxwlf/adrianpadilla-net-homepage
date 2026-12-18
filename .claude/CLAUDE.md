# Project constitution — adrianpadilla.net

## Non-negotiables

- Site must work without JavaScript (progressive enhancement is mandatory).
- Any new interactive behavior must have an accessible baseline (keyboard + screen readers).
- Keep JS minimal; prefer HTML/CSS first.
- No regressions allowed in: Lighthouse budgets, a11y tests, HTML validation, and security scans.

## Local contract

- Run `make setup` once per clone or worktree. It creates `.venv/` and activates
  the committed git hooks. Run `make restore` to install Node dependencies.
- `make ci` also needs **OpenTofu** (`brew install opentofu`), which `make setup`
  does not install — it checks `infra/` formatting alongside everything else.
- Always run: `make ci` before opening a PR.
- If CI fails, fix the root cause (do not disable gates without explicit approval).
- Commit messages must follow Conventional Commits; the `commit-msg` hook enforces it.
- Work lands on **`develop`** by pull request. `main` is the record of what is in
  production. Both are protected; never push to either directly, and never use
  `--no-verify`.
- **Never rewrite history on a long-lived branch or a published tag.** `main` and
  `develop` are long-lived: no rebase, no amend, no force-push, no reset that
  moves either backward. Feature branches are not long-lived — rebase and squash
  them freely _before_ they land. Published tags never move or get deleted: the
  release artifact's provenance attestation and digests are what prove a running
  site came from this repo, and a moved tag is the one thing that breaks the
  trail from a deployed version back to its source. The rule is enforced, not
  just documented: both rulesets carry `non_fast_forward`, and the admin bypass
  is `bypass_mode: "pull_request"`, which does not apply to a force-push. So the
  only actor that _could_ rewrite either branch is the release App — which is why
  `promote-prod.yml` advances `main` with `force: false`.
  - One closed exception, 2026-11-07: `main` was reset from `5f0d9b6` to
    `91d4ca9` (`v1.3.4`) to discard four `chore: record vX in production` merge
    commits. They were reachable only from `main` and each had a tree identical
    to the tag it recorded, so the operation changed no content and orphaned
    nothing else — `git rev-list --count develop..main` was exactly 4, and
    `main`'s pre-`develop` history was already contained in `develop`. It was
    done to put `main` into the fast-forward-only state this rule can actually
    hold. Do not treat it as precedent; the mechanism that made those commits is
    gone.

## Architecture

- Eleventy builds from `src/` to `dist/`.
- `eng/scripts/generate-sitemap.mjs` writes `dist/sitemap.xml`.
- `make ci` is the single gate; the workflows in `.github/workflows/` are thin
  wrappers around it. Change what CI does in the `Makefile`, `package.json` or
  `.pre-commit-config.yaml`, not in workflow YAML.
- **The pipeline builds once and promotes the result.** A merge to `develop`
  produces one versioned, hash-verified release package; the test environment
  deploys it automatically and production deploys the _same bytes_ after you
  approve. Nothing rebuilds on the way to production. See
  @docs/deployment.md.
- **Host configuration is infrastructure, content is the artifact.**
  `staticwebapp.config.json` is never copied into the build output; per-
  environment variants are written at packaging time and selected at deploy.
  See @docs/hosting-setup.md.
- **Three things are code, not settings**, and each has a `make` target plus a
  README explaining what the API cannot reproduce:
  - branch protection — `.github/rulesets/*.json`, `make rulesets-apply`
  - deployment environments — `.github/environments/*.json`, `make environments-apply`
  - action dependencies — `.github/workflows/actions.lock`, `make actions-lock`
- A required check's `context` is a workflow job id — renaming one without the
  other makes PRs hang forever. A job with a `paths:` filter must never be
  required, for the same reason.
- `infra/test/` and `infra/prod/` describe both environments in OpenTofu, in
  nearly the same shape. The one deviation is deliberate and is about **who
  applies**, not about what the environments are: `infra/prod/` manages its
  `www` custom-domain binding as a resource, `infra/test/` does not manage its
  binding at all. The provider polls a subscription-level operation status after
  creating one, and the test identity's `Contributor` stops at its resource
  group, so CI gets a 403 — while prod is only ever applied by a human with
  broader rights. `eng/scripts/test-env.sh` binds it with `az staticwebapp hostname
set --no-wait` instead. Do not "restore the symmetry" by adding the resource
  back or by widening the identity to subscription scope. See @docs/deployment.md.
  Every `tf-*` target takes `INFRA_ENV`, defaulting to `test`:
  `make tf-plan INFRA_ENV=prod`. Neither owns any DNS — the
  `adrianpadilla.net` zone also serves several unrelated services, so no
  OpenTofu configuration here is allowed zone-level DNS rights and every
  production record is made by hand. Production's apex binding is likewise
  manual, because only `cname-delegation` validation is polled by the provider.
  The cutover runbook is in @docs/deployment.md.
- **The test environment is disposable, and that is the one DNS exception.**
  `make test-env-teardown` destroys the test Static Web App — never its resource
  group, which `infra/test/` reads with a `data` block and so cannot destroy —
  and parks `test.adrianpadilla.net` on production. `make test-env-restore`
  rebuilds it and repoints the record; `release.yml` runs that before every
  deploy to test, so **deploying is what switches the DNS back**. A rebuilt app
  gets a new `*.azurestaticapps.net` hostname, so that record cannot be static;
  leaving it on a released hostname would be a dangling-CNAME takeover. The test
  identity therefore holds `DNS Zone Contributor` scoped to the single
  `CNAME/test` record set and nothing wider, and `eng/scripts/test-env.sh` only ever
  writes that record, never deletes it. The production identity still holds no
  DNS permission at all.
- Parking is not redirecting. `test.adrianpadilla.net` resolves into production
  but is bound to nothing there — production is Free SKU with both custom-domain
  slots spent — so it does not answer 301. Do not "fix" that by binding it to
  the production app: `staticwebapp.config.json` cannot match on `Host`, so
  production would serve its own content and canonicals on the test hostname
  without `X-Robots-Tag: noindex`. See @docs/deployment.md.

## References

- See @.claude/rules/performance.md
- See @.claude/rules/a11y.md
- See @.claude/rules/security.md
- See @.claude/rules/seo.md
- See @.claude/rules/ci-contract.md
