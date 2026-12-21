#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
assets=$(mktemp -d)
trap 'rm -rf -- "$assets"' EXIT

# Verify the release artifact before executing the validator.
if [[ -z ${SOLANA_TEST_VALIDATOR:-} ]]; then
  archive="$assets/agave.tar.bz2"
  curl --fail --silent --show-error --location --retry 3 \
    'https://github.com/anza-xyz/agave/releases/download/v4.4.1/solana-release-x86_64-unknown-linux-gnu.tar.bz2' -o "$archive"
  echo "5b0f0fc7e4eedace05f6455de00aa1f2f3d1642068f1e8d50760ba49112c3941  $archive" | sha256sum --check
  tar -xjf "$archive" -C "$assets"
  export SOLANA_TEST_VALIDATOR="$assets/solana-release/bin/solana-test-validator"
fi
"$SOLANA_TEST_VALIDATOR" --version
# A fresh Agave ledger needs the same standard program IDs used by the client.
fetch_program() {
  local repo="$1" tag="$2" binary="$3" digest="$4"
  curl --fail --silent --show-error --location --retry 3 \
    "https://github.com/solana-program/$repo/releases/download/$tag/$binary" -o "$assets/$binary"
  echo "$digest  $assets/$binary" | sha256sum --check
}
fetch_program token program@v3.5.0 spl_token.so 18264f491c7e0ad056dd36f42f8de6d1fedf9f044d1f521e714b4dc6b61594b6
fetch_program associated-token-account program@v1.1.2 spl_associated_token_account.so 9ba8d4dfec9ca6ba8480f7f4edcc1a90184271db44e238ea0f09bba47ad2d8a9
fetch_program memo program@v3.0.0 spl_memo.so f520eaf096361abbb9639ea4dc3e5388a87b9330e121f476607b87c46ef67954
export SOLANA_TEST_PROGRAM_DIR="$assets"
# Build in parallel with the older, long-running validator suite. The shell
# propagates failures from either suite to the required integration check.
(
  export PATH="$(dirname "$SOLANA_TEST_VALIDATOR"):$PATH"
  # Use the pinned Linux release directly. Avoid release metadata lookups
  # on shared runners and never overwrite the developer's installed tools.
  export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
  original_home="$HOME"
  export HOME="$assets/build-home"
  tools="$HOME/.cache/solana/v1.57/platform-tools"
  mkdir -p "$tools"
  curl --fail --silent --show-error --location --retry 3 --retry-all-errors \
    'https://github.com/anza-xyz/platform-tools/releases/download/v1.57/platform-tools-linux-x86_64.tar.bz2' -o "$assets/tools.tar.bz2"
  echo "b0f7af104adf726fff2a6a09ea2eb2f2d2965c92295f4d7388c08d140e0c2b00  $assets/tools.tar.bz2" | sha256sum --check
  tar -xjf "$assets/tools.tar.bz2" -C "$tools"
  export PATH="$tools/rust/bin:$PATH"
  cargo-build-sbf --skip-tools-install --no-rustup-override --arch v0 --tools-version v1.57 --manifest-path programs/paid-term/Cargo.toml --sbf-out-dir "$assets" -- --locked
  export PAID_PROGRAM="$assets/paid_term.so"
  # LiteSVM 0.8 runs v0. Validate the actual Devnet v3 build on Agave.
  cargo-build-sbf --skip-tools-install --no-rustup-override --arch v3 --tools-version v1.57 --manifest-path programs/paid-term/Cargo.toml --sbf-out-dir "$assets/v3" -- --locked
  export PAID_DEPLOY="$assets/v3/paid_term.so"
  for arch in v0 v3; do
    cargo-build-sbf --skip-tools-install --no-rustup-override --arch "$arch" --tools-version v1.57 --manifest-path programs/club-vault/Cargo.toml --sbf-out-dir "$assets/$arch" -- --locked
  done
  export CLUB_PROGRAM="$assets/v0/club_vault.so" CLUB_DEPLOY="$assets/v3/club_vault.so"
  sha256sum "$CLUB_DEPLOY"
  export HOME="$original_home"
  sha256sum "$PAID_DEPLOY"
  node --test integration/founder-runtime.mjs integration/treasury-runtime.mjs integration/club-browser.mjs integration/club-runtime.mjs integration/term-runtime.mjs integration/term-validator.mjs integration/paid-matchday.mjs integration/wallet-browser.mjs integration/prospect-runtime.mjs integration/prospect-validator.mjs
) &
terms=$!
node --test integration/division-browser.mjs integration/payout-runtime.mjs integration/transfer-runtime.mjs integration/payouts.mjs integration/ranked-intake-browser.mjs integration/role-planner-browser.mjs integration/staff-study-browser.mjs integration/relationship-study-browser.mjs
wait "$terms"
node --test integration/coach-browser.mjs integration/coach-validator.mjs
