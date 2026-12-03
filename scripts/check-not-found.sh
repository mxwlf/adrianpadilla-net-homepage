#!/usr/bin/env bash
#
# Asserts what a live site serves for a URL that does not exist: HTTP 404, the
# site's own 404.html, and every header the host config declares.
#
#   check-not-found.sh BASE_URL HOST_CONFIG
#   check-not-found.sh --response HEADERS BODY HOST_CONFIG   # saved curl output (tests)
#
# Run by release.yml against the test environment, through `make
# check-not-found`. Only the real host can show this: `serve`, which the
# Playwright suites use, answers a missing path with dist/404.html on its own.
# Kept apart from check-security-headers.sh, which refuses any non-200 so that
# an unreachable host is reported as one.

set -euo pipefail

if [ "${1:-}" = "--response" ] && [ $# -eq 4 ]; then
  HEADER_FILE="$2"
  BODY_FILE="$3"
  HOST_CONFIG="$4"
  STATUS="$(tr -d '\r' < "$HEADER_FILE" | grep -E '^HTTP/' | tail -n1 | awk '{print $2}')"
elif [ $# -eq 2 ]; then
  URL="${1%/}/does-not-exist"
  HOST_CONFIG="$2"
else
  echo "usage: $0 BASE_URL HOST_CONFIG | $0 --response HEADERS BODY HOST_CONFIG" >&2
  exit 2
fi

# Read before any request, so a wrong config path fails here instead of
# producing an empty list that every response satisfies.
DECLARED="$(jq -er '.globalHeaders | keys[]' "$HOST_CONFIG")"

if [ -n "${URL:-}" ]; then
  echo "Checking the not-found response for $URL"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  HEADER_FILE="$TMP/headers"
  BODY_FILE="$TMP/body"
  if ! STATUS="$(curl -sS --retry 3 --retry-all-errors --max-time 20 \
    -D "$HEADER_FILE" -o "$BODY_FILE" -w '%{http_code}' "$URL")"; then
    echo "::error::could not reach $URL — nothing was checked"
    exit 1
  fi
fi

tr -d '\r' < "$HEADER_FILE"

# A 200 here would make every missing URL a soft 404.
if [ "$STATUS" != "404" ]; then
  echo "::error::${URL:-$HEADER_FILE} returned HTTP $STATUS, want 404"
  exit 1
fi

# Azure's default page is titled "404: Not found"; this heading is only in
# src/pages/404.njk.
if ! grep -q 'Page Not Found</h1>' "$BODY_FILE"; then
  echo "::error::${URL:-$BODY_FILE} is not the site's 404.html — responseOverrides was not applied"
  exit 1
fi

# Presence only: the values are the same config, and check-security-headers.sh
# already judges them on `/`. What can go wrong here is a header not arriving.
ABSENT=""
while IFS= read -r name; do
  grep -qi "^${name}:" "$HEADER_FILE" || ABSENT="$ABSENT $name"
done <<< "$DECLARED"

if [ -n "$ABSENT" ]; then
  echo "::error::the 404 response is missing globalHeaders:$ABSENT"
  exit 1
fi
echo "Missing URLs get the site's 404 page, status 404, with every declared header."
