#!/usr/bin/env bash
# Live tests against the KSeF TEST environment. See README "KSeF live tests".
set -euo pipefail

if [[ -z "${KSEF_TEST_TOKEN:-}" || -z "${KSEF_TEST_NIP:-}" ]]; then
  # In CI a missing secret is a broken setup, so a green job must never mean "nothing ran".
  if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
    echo '::error title=KSeF live tests did not run::Repository secrets KSEF_TEST_TOKEN and KSEF_TEST_NIP are required.'
    exit 1
  fi
  echo 'KSeF live tests SKIPPED, nothing was verified: set KSEF_TEST_TOKEN and KSEF_TEST_NIP to run them.'
  exit 0
fi

# CI builds in an earlier step that has no access to the secrets.
if [[ -z "${GITHUB_ACTIONS:-}" ]]; then
  pnpm --filter '@ksiegowy/api^...' build
fi
pnpm --filter @ksiegowy/ksef-client test:live
pnpm --filter @ksiegowy/api test:live
