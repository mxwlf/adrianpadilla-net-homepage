# Host configuration

How response headers reach the browser. For how a change reaches the site at
all, see [deployment.md](deployment.md).

The site is served by **Azure Static Web Apps**. There are two apps, one per
environment, each in its own Azure subscription:

| Environment | Hostname                   | Azure resource                    |
| ----------- | -------------------------- | --------------------------------- |
| production  | `adrianpadilla.net`, `www` | `adrianpadilla-net-homepage`      |
| test        | `test.adrianpadilla.net`   | `adrianpadilla-net-homepage-test` |

## Where the headers live

One file: **`staticwebapp.config.json`**, committed at the repository root. It
holds the `routes` cache rules and the `globalHeaders` block — Content Security
Policy, `Strict-Transport-Security`, `Permissions-Policy`.

It is **not** copied into the build output. `eng/scripts/release-package.mjs` reads
it at packaging time and writes two variants into the release package:

```
host-config/prod/staticwebapp.config.json   the committed file, verbatim
host-config/test/staticwebapp.config.json   the same, plus X-Robots-Tag
```

The deploy then points Azure's `config_file_location` input at whichever
directory matches the environment. That is the whole mechanism, and it exists
for one reason: **host configuration is infrastructure, content is the
artifact.** Keeping the config out of `site/` is what lets both environments
serve a byte-identical site with one hash, while still differing in how the host
answers.

Both variants derive from the single committed file, so a CSP or HSTS change
cannot land in one environment and not the other. The only sanctioned
difference is `X-Robots-Tag: noindex, nofollow` on the test host — the test site
serves production's bytes, canonical URLs included, so the canonical asks search
engines not to index the staging host and the header tells them.

## Changing a header

1. Edit `staticwebapp.config.json`.
2. `make package RELEASE_VERSION=0.0.0-dev` and inspect both files under
   `release/host-config/`.
3. Open a pull request. The change reaches test on the next release and
   production when you promote it.

Both deploy jobs assert on the result rather than trusting it: the test deploy
requires `X-Robots-Tag: noindex` to be present **and** the canonical to still
point at production, and the production promotion requires that header to be
**absent** and a CSP to be present. Shipping the wrong variant fails the deploy
instead of quietly de-indexing the live site.

## Known gap

**The config file is not the whole picture.** `globalHeaders` declares
`Permissions-Policy`, `Strict-Transport-Security`, `Content-Security-Policy`,
`X-Frame-Options`, `Referrer-Policy` and `X-Content-Type-Options`, but Azure
Static Web Apps adds headers of its own. Measured against test on 2026-11-24,
running v1.4.3, whose config declared neither of the last two headers and still
had HSTS at `max-age=300`:

```console
$ curl -sI https://test.adrianpadilla.net/ | grep -iE 'content-type-options|referrer|strict-transport'
strict-transport-security: max-age=300; includeSubDomains
referrer-policy: same-origin
x-content-type-options: nosniff
```

And on 2026-11-25, running v1.5.0, which declares all three:

```console
$ curl -sI https://test.adrianpadilla.net/ | grep -iE 'content-type-options|referrer|strict-transport'
strict-transport-security: max-age=86400; includeSubDomains
referrer-policy: same-origin
x-content-type-options: nosniff
```

So `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin` were
served by the platform before they were declared. Now that `globalHeaders`
declares them with the same values, each is still sent once: the declared
header replaces Azure's default, and neither depends on the host any more. An
earlier version of this section claimed they were missing, which was read off
the config file instead of off the wire. Check the wire:
`make check-headers URL=https://test.adrianpadilla.net/` runs the same
assertions as the monitor and the test deploy, and also fails when a header is
sent more than once with different values. It only notes identical copies,
which is what you would see if Azure ever kept its default next to a declared
header.

One gap remains, narrower than it looked:

- **`Strict-Transport-Security: max-age=2592001`** (30 days and one second) is
  one step of a staged raise from the `max-age=300` trial value, after
  `max-age=86400`. Production wants something on the order
  of a year. The apex serves the header with `includeSubDomains`, so it covers
  every host in the `adrianpadilla.net` zone, including the unrelated
  services that share it, not only `www.` and `test.`. Browsers keep enforcing
  the lifetime they last saw even if the header is lowered, so confirm every
  subdomain serves valid HTTPS before the next step.
  `eng/scripts/check-security-headers.sh` fails if `max-age` drops below
  `HSTS_FLOOR`; move the floor with the header.

`Referrer-Policy: same-origin` used to be a second gap, because the rule asked
for `strict-origin-when-cross-origin`. The rule was changed to match the served
value: `same-origin` never sends more than the other value, and nothing on the
site needs a referrer. The value was Azure's default and is now declared in
`globalHeaders`, so it no longer depends on the host.

`X-Frame-Options: DENY` is declared in `globalHeaders` even though the CSP's
`frame-ancestors 'none'` already covers framing, and a CSP-aware browser is
required by spec to ignore it. It is not there for the browser; it is there so
framing protection does not depend on one string staying correct.

The CSP is a single hand-maintained line. If an edit drops `frame-ancestors`
from it, the `Content-Security-Policy` header still exists, a presence check
still passes, and nothing reports that the site became framable. That is not
hypothetical: the same line had lost the `base-uri 'self'` that
`.claude/rules/security.md` tells us to default to, and nothing recorded the
loss or noticed it for as long as it stood. It was restored on 2026-11-09.
`X-Frame-Options` is a separate header with an independent failure mode, which
is the whole value of it.

So: do not remove it as redundant. Redundant is the point.

Any change to these headers alters live responses, so each belongs in its own
change with its own verification.

## What used to be here

This file previously described choosing between Cloudflare Pages, Netlify and
GitHub Pages, and copying a provider-specific `_headers` file into `dist/` with
`HOSTING_TARGET=… ./scripts/copy-headers.sh`. None of that was ever used on this
site — it came from the template, the script was wired into no build step, and
its CSP had drifted from the one actually enforced. `ops/headers/` and
`scripts/copy-headers.sh` have been removed.
