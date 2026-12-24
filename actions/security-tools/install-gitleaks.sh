#!/usr/bin/env bash
# Installs the pinned gitleaks: reuses the archive the runner cache holds, else downloads it with retries and a
# connect timeout (a short GitHub outage never reddens a job, krizaka-internal#7306). The sha256 is checked before install.
# Inputs (env): GITLEAKS_VERSION, GITLEAKS_SHA256_LINUX_X64, GITLEAKS_SHA256_DARWIN_ARM64, GITLEAKS_CACHE_DIR,
# RUNNER_OS; optional GITLEAKS_INSTALL_DIR, GITLEAKS_SUDO (empty: no sudo).
set -euo pipefail

version="${GITLEAKS_VERSION:?GITLEAKS_VERSION is required}"
cache="${GITLEAKS_CACHE_DIR:?GITLEAKS_CACHE_DIR is required}"

if command -v gitleaks >/dev/null 2>&1 && gitleaks version 2>/dev/null | grep -qF "${version}"; then
  echo "gitleaks ${version} already installed"
  exit 0
fi

if [[ "${RUNNER_OS:-}" == "macOS" ]]; then
  platform="darwin_arm64"
  expected="${GITLEAKS_SHA256_DARWIN_ARM64:?}"
  dest="${GITLEAKS_INSTALL_DIR:-/opt/homebrew/bin}"
  sudo_cmd=""
else
  platform="linux_x64"
  expected="${GITLEAKS_SHA256_LINUX_X64:?}"
  dest="${GITLEAKS_INSTALL_DIR:-/usr/local/bin}"
  sudo_cmd="${GITLEAKS_SUDO-sudo}"
fi

archive="${cache}/gitleaks_${version}_${platform}.tar.gz"
mkdir -p "${cache}"

verified() { echo "${expected}  ${archive}" | shasum -a 256 -c - >/dev/null 2>&1; }

if [[ -f "${archive}" ]] && verified; then
  echo "gitleaks ${version}: archive restored from the cache, nothing downloaded"
else
  rm -f "${archive}"
  curl --proto '=https' --tlsv1.2 -sSfL --retry 3 --retry-all-errors --retry-delay 5 \
    --connect-timeout 10 --max-time 120 \
    -o "${archive}.part" \
    "https://github.com/gitleaks/gitleaks/releases/download/v${version}/gitleaks_${version}_${platform}.tar.gz"
  mv "${archive}.part" "${archive}"
  verified || { rm -f "${archive}"; echo "gitleaks ${version}: sha256 mismatch" >&2; exit 1; }
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/gitleaks.XXXXXX")"
tar -xzf "${archive}" -C "${work}" gitleaks
# shellcheck disable=SC2086 # sudo_cmd is empty or the single word "sudo"
${sudo_cmd} install -m 755 "${work}/gitleaks" "${dest}/gitleaks"
rm -rf "${work}"
