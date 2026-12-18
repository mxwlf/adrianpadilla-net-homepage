# Branch protection as code

The JSON files in `.github/rulesets/` are this repository's GitHub **rulesets** —
branch protection — stored as code. Manage them from the repository root:

```sh
make rulesets-apply     # create/update the rulesets on GitHub
make rulesets-diff      # fail if GitHub no longer matches these files
make rulesets-export    # overwrite these files from GitHub (after a UI edit)
```

All three run [`eng/scripts/github-rulesets.sh`](../../eng/scripts/github-rulesets.sh),
which talks to `/repos/{owner}/{repo}/rulesets` via `gh api`. The `gh ruleset`
command group is read-only (`check`, `list`, `view`), so it cannot do this.

This file covers how the rules are _stored and rebuilt_, and which of this
site's checks gate a merge. The pattern comes from
[`git-template`](https://github.com/mxwlf/git-template); the required-check list
below is specific to this repository.

## What the shipped rulesets enforce

There are two rulesets, because there are two long-lived branches. `develop` is
the integration branch that pull requests land on; `main` is the record of what
is deployed to production, advanced only after a release is promoted. Everything
else is a short-lived branch that exists only long enough to carry one pull
request, and needs no rules of its own: it cannot reach either protected branch
except through a reviewed, CI-gated pull request.

| `main-protection`         |                                                                 |
| ------------------------- | --------------------------------------------------------------- |
| Enforcement               | `active`                                                        |
| Direct pushes             | blocked — pull request required, from any branch                |
| Required checks           | `ci`, `lighthouse`, `dependency-review`, `osv-scan`, `gitleaks` |
| Branch must be up to date | yes                                                             |
| Approvals                 | 1, admins may bypass in a PR                                    |
| Merge methods             | merge commits only (see below)                                  |
| Signed commits            | required                                                        |
| Force push / deletion     | blocked                                                         |

Three consequences worth knowing:

- **Merges must happen through GitHub.** Direct pushes to `main` are blocked, and
  `required_signatures` means whatever lands there must be signed. GitHub signs
  the merge commit it creates, which satisfies the rule. A local push will be
  rejected.
- **The merge method is a merge commit, chosen to preserve authorship.** A merge
  commit adds one new object and leaves the branch's own commits untouched, so
  each keeps the signature its author made. Squash and rebase both rewrite
  history: a squash collapses the branch into one new GitHub-signed commit, and a
  rebase rewrites every commit — which _discards_ the author's signature, leaving
  GitHub nothing to re-sign with. Listing `rebase` alongside
  `required_signatures` yields a merge button that always fails with _"Base
  branch requires signed commits. Rebase merges cannot be automatically signed by
  GitHub."_ The cost of merge commits is that `main` is not linear; that is the
  deliberate trade for keeping author signatures in the history.
- **The admin bypass is real.** `bypass_mode: "pull_request"` lets an admin merge
  a pull request whose checks are red. It prevents an accidental merge, not a
  deliberate one. On this single-maintainer repo it is also what makes
  `required_approving_review_count: 1` satisfiable at all, since you cannot
  approve your own pull request.

## The required checks, and why these five

Each `context` below is the name GitHub reports a check under — the **job id**
in the workflow (or the job's `name:`, when it sets one). Rename a job and the
required check is never reported, so the pull request waits on it forever.
Change both together.

| Context             | Workflow         | Gates                                               |
| ------------------- | ---------------- | --------------------------------------------------- |
| `ci`                | `ci.yml`         | `make ci` — git hygiene, lint, build, tests         |
| `lighthouse`        | `lighthouse.yml` | Lighthouse lab budgets (perf ≥0.90, a11y/SEO ≥0.95) |
| `dependency-review` | `security.yml`   | New dependencies, failing on severity ≥ high        |
| `osv-scan`          | `security.yml`   | Known vulnerabilities in the dependency tree        |
| `gitleaks`          | `secrets.yml`    | Hardcoded secrets                                   |

Two checks that run on pull requests are deliberately **not** required:

- **`codeql`** (`security.yml`) carries `if: github.event_name != 'pull_request'`,
  so it is skipped on every pull request. GitHub reports a job skipped by its own
  `if:` as _successful_, so requiring it would add a check that is always green
  and signals nothing. CodeQL still runs on pushes to `main` and weekly, which is
  where its findings land. Make it required only if you first change that `if:`
  so the job actually runs on pull requests.
- **`lychee`** (`linkcheck.yml`) resolves external URLs, so it fails on other
  people's outages and rate limits. Blocking a merge on the uptime of third-party
  sites trades more false stops than it prevents bad merges; it runs on pull
  requests and weekly as a report.

Because `strict_required_status_checks_policy` is on, the branch must also be up
to date with its base before merging — if the base moves, update the branch and
let all five run again.

Both rulesets require the same five contexts. The `push:` triggers in those
workflows list `main` and `develop`, but that is only what produces post-merge
runs: `pull_request:` carries no branch filter, so a pull request into either
branch reports all five regardless.

## How `develop-protection` differs from `main-protection`

Two rules on `main` are deliberately absent from `develop`.

- **`required_signatures` is not on `develop`.** release-please maintains
  `CHANGELOG.md` and the version manifest by pushing commits through the GitHub
  Git Data API (`octokit.git.createCommit`, by way of `code-suggester`) rather
  than the GraphQL `createCommitOnBranch` mutation that produces GitHub-signed
  commits. Its commits are therefore unsigned, and its `--signoff` option adds a
  `Signed-off-by` trailer, which is a DCO attestation and not a signature. With
  `required_signatures` on `develop`, every release pull request would be
  unmergeable. `main` keeps the rule, and every human change that reaches
  `main` is a GitHub-created merge commit.

  Be precise about what `main` keeping the rule actually buys, because the
  promotion workflow's bypass actor erodes part of it. `required_signatures`
  checks every commit a push introduces, not just the tip. The `record` job in
  `promote-prod.yml` fast-forwards `main` onto a commit that is already on
  `develop`, which carries release-please's unsigned commits as ancestors — and
  it only succeeds because `bypass_mode: "always"` skips this rule along with
  the rest of the ruleset. Note there is no GitHub-signed merge commit involved
  to soften that: since v1.3.4 the job moves a ref rather than creating a merge,
  so the tip `main` lands on is whatever `develop` had, signed or not. What
  remains true, and is the thing worth having, is that **no human reaches
  `main` except through a reviewed pull request whose own commits are signed.**
  Dropping the `record` job restores the stronger property; see
  `docs/deployment.md`.

- **`creation` is not on `develop`.** On `main` it is belt-and-braces alongside
  `deletion`. Repeating it here would buy nothing — `deletion` already blocks
  removing the branch — while adding a way to get locked out: the admin bypass is
  `bypass_mode: "pull_request"`, which does not apply to creating a branch, so a
  `develop` that somehow needed recreating could not be recreated without first
  editing the ruleset.

**Apply order matters.** `develop` must exist _before_ `make rulesets-apply`
installs `develop-protection`, and the workflows must already report the five
contexts on a `develop` pull request. A required context that is never reported
leaves pull requests waiting on it forever.

## The ruleset cannot enable a merge method the repository forbids

`allowed_merge_methods` only _narrows_ what the repository already permits. The
repository has its own `allow_merge_commit` / `allow_squash_merge` /
`allow_rebase_merge` switches, they are not part of any ruleset, and this file
cannot set them. Ask for a method the repository has switched off and the merge is
refused outright:

> Merge commits are not allowed on this repository.

This repository already has merge commits enabled, so nothing is needed here. If
that ever changes, enable it under **Settings → General → Pull Requests**, or:

```sh
gh api --method PATCH repos/OWNER/REPO -F allow_merge_commit=true
```

This is one of two parts of the gate that `make rulesets-apply` cannot reproduce
for you, because it lives on the repository rather than in a ruleset.

## The other one: the SHA-pinning policy

GitHub enforces action pinning rather than leaving it to review. The setting is
an Actions policy, not a ruleset, so nothing in `.github/rulesets/` describes it:

```sh
# Check it
gh api repos/OWNER/REPO/actions/permissions --jq .sha_pinning_required

# Set it (send the other fields too -- a PUT replaces the whole object)
gh api --method PUT repos/OWNER/REPO/actions/permissions \
  -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
```

A workflow that references a tag or a branch is then refused at the `Set up job`
step, before any action executes:

> The actions `actions/checkout@v7` and `lycheeverse/lychee-action@v2` are not
> allowed in `OWNER/REPO` because all actions must be pinned to a full-length
> commit SHA.

**The lockfile satisfies this policy, so the workflows do not carry SHAs.**
`uses:` lines reference a full semver tag and `.github/workflows/actions.lock`
records the commit. The two policies are independent checks that layer, and an
onboarded workflow passes the SHA one without a SHA in sight. That is verified,
not assumed: the pull request that introduced the lockfile replaced every SHA
with a tag while this policy was active, and every check passed.

Enabling this policy is only safe once every workflow is covered — by the
lockfile, or by SHAs if there is no lockfile yet. Otherwise it blocks every run
in the repository. Audit first:

```sh
make actions-lock-verify-local   # with a lockfile: offline coverage check
# or, without one, find unpinned uses: lines
git grep -hoE 'uses: *[^ ]+' -- .github/workflows/ | grep -vE '@[0-9a-f]{40}$'
```

One consequence that is easy to be surprised by: **re-running a historical run
fails.** A re-run replays the workflow file from that run's commit, so anything
from before the repository was covered is now blocked, with the error above. The
run is not recoverable; push the change again on a current commit instead.

## Require lockfile

A second Actions policy, independent of the first. It blocks runs of workflows
that are not onboarded to `.github/workflows/actions.lock` — **including
workflows with no `uses:` dependencies at all**. How the two interact:

| Workflow                                         | SHA pinning            | Require lockfile |
| ------------------------------------------------ | ---------------------- | ---------------- |
| In the lockfile                                  | passes, no SHAs needed | passes           |
| Not in the lockfile, `uses:` pinned to SHAs      | passes                 | **blocked**      |
| Not in the lockfile, `uses:` on tags or branches | **blocked**            | **blocked**      |

**Not currently enabled, and it may not be available on this account.** The
policy lives in workflow execution policies rather than in
`/actions/permissions`. That API exists here —
`GET /repos/OWNER/REPO/actions/policies` answers, and a policy with no rules can
be created — but no rule type for the lockfile requirement could be configured
through it. The documentation gates the feature behind a version flag and
presents the how-to as GitHub Enterprise Cloud, so check
**Settings → Actions → Policies** in the web UI for whether it is offered before
assuming the API is simply being guessed at wrongly.

The lockfile and its verification job stand on their own regardless: they are
what actually pins the dependencies, and the `actions-lock` check is what stops
a workflow merging without being onboarded. The policy would only add a runtime
backstop.

If it does become available, note that **Evaluate** mode — which reports what
would have been blocked without blocking it — is Enterprise Cloud only, so here
it is active or off with no dry run. Order matters:

1. The lockfile must already be on the default branch.
2. `make actions-lock-verify` must pass, confirming every workflow is covered.
3. The `actions-lock` job must be reporting on pull requests, so a new workflow
   cannot merge without being onboarded. That job is what makes the policy safe
   to leave active; without it, adding a workflow and forgetting to run
   `make actions-lock` blocks it at run time instead of at review time.

Reusable workflows are not covered by the caller's lockfile. If this repository
ever calls one from elsewhere, that repository needs its own lockfile or this
policy blocks the calling workflow.

## What is portable between repositories

Most ids in these files mean the same thing everywhere:

- **`integration_id: 15368`** in `required_status_checks` is the GitHub Actions
  app — a global app id, identical in every repository. All five required checks
  are GitHub Actions jobs, so they all use it.
- **`actor_type: "RepositoryRole"`, `actor_id: 5`** is the repository admin
  role. Role ids are global too.

**One id is not portable, and is committed anyway:**
`actor_type: "Integration"`, `actor_id: 5622267` in `main-protection` is the
release App whose token the `record` job in `promote-prod.yml` uses to advance
`main`. App ids are global, so the value is stable — but that App is installed
on this account only, so a repository created from this template must replace it
with its own, or drop the entry along with the `record` job.

It is committed because the alternative is worse. `main` accepts only reviewed
pull requests, so the promotion cannot advance it without this bypass; leaving
the entry out meant `make rulesets-diff` reported drift permanently, and the
next `make rulesets-apply` would have deleted the live bypass and broken the
following promotion with the 403 that `promote-prod.yml` warns about. A
not-portable id that is written down beats one that only exists on GitHub.

Do **not** commit rulesets that reference `actor_type: "Team"` or specific
users: those ids are scoped to one organization or account and will resolve to
the wrong thing, or fail, in another repo.

Ruleset **ids** are likewise per repository, which is why `apply` matches on the
`name` field instead. Rename a ruleset in one of these files and the next
`apply` creates a second one rather than renaming the original.

## Why these targets are not part of `make ci`

Rulesets are admin API surface. A workflow's default `GITHUB_TOKEN` cannot read
them and cannot be granted the rights via `permissions:`, so a `rulesets-diff`
step in CI would fail for reasons that have nothing to do with the code under
test — and it would break the rule that `make ci` behaves the same on a laptop
as in a pipeline. Run these locally, or from a workflow with an admin PAT if you
want drift detection enforced.

## Editing

JSON has no comments. `eng/scripts/github-rulesets.sh` strips any key beginning with
`_`, so a `"_comment"` key in these files is harmless — but `make rulesets-export`
regenerates them verbatim from the API and will drop it. Durable explanation
belongs in this file.

These files are listed in [`.prettierignore`](../../.prettierignore) on purpose.
`make rulesets-export` writes them in the canonical form the script normalizes to
(2-space indent, sorted keys, one array element per line); Prettier collapses
short arrays, so letting it reformat them would make every export dirty the tree
and every `make lint` undo the export.

If you change protection in the GitHub UI, run `make rulesets-export` to bring
the change back into the repo; otherwise the next `make rulesets-apply` will
silently revert it.

**`apply` never deletes.** It creates and updates the rulesets named by the files
in `.github/rulesets/`, and ignores anything else on the repo. Removing a file therefore leaves its
ruleset live on GitHub — delete that one yourself:

```sh
id=$(gh api repos/OWNER/REPO/rulesets --jq '.[] | select(.name=="NAME") | .id')
gh api --method DELETE repos/OWNER/REPO/rulesets/$id
```

The omission is deliberate: a prune step would give a script that runs against
any repo the power to remove protection it did not create.
