#!/usr/bin/env bash
set -u -o pipefail

REGISTRIES=(
  "https://package-mirror.liara.ir"
  "https://package-mirror.liara.ir/repository/npm"
  "https://mirror2.chabokan.net/npm/"
  "https://mirror2.chabokan.net/"
  "https://archive.ito.gov.ir/npm/"
  "https://hub.megan.ir/npm"
  "https://hub.megan.ir/"
)

INSTALL_ARGS=(run install:all --progress=true --loglevel=http)
MAX_SECONDS=7200
ATTEMPT_TIMEOUT=300
CACHE_ADD_TIMEOUT=120
DELAY=5

START_TIME="$(date +%s)"
ROUND=0
LOGFILE="/tmp/npm-install-retry.log"
BROKEN_URLS_LOG="/tmp/npm-broken-urls.log"
BROKEN_SPECS_LOG="/tmp/npm-broken-specs.log"
LOCKFILE="package-lock.json"
LOCKFILE_BAK=""

normalize_registry() {
  local url="$1"
  url="${url%/}"
  printf '%s\n' "$url"
}

fix_bad_url() {
  local url="$1"
  url="${url//\/repository\/npm\/repository\/npm\//\/repository\/npm\/}"
  url="${url//\/npm\/npm\//\/npm\/}"
  printf '%s\n' "$url"
}

elapsed_seconds() {
  local now
  now="$(date +%s)"
  printf '%s\n' "$((now - START_TIME))"
}

time_left() {
  local elapsed
  elapsed="$(elapsed_seconds)"
  printf '%s\n' "$((MAX_SECONDS - elapsed))"
}

ensure_lockfile_backup() {
  if [ -f "$LOCKFILE" ] && [ -z "$LOCKFILE_BAK" ]; then
    LOCKFILE_BAK="${LOCKFILE}.bak.$(date +%s)"
    cp -f "$LOCKFILE" "$LOCKFILE_BAK" 2>/dev/null || true
  fi
}

repair_package_lock_global() {
  if [ -f "$LOCKFILE" ]; then
    ensure_lockfile_backup
    perl -0pi -e 's#/repository/npm/repository/npm/#/repository/npm/#g' "$LOCKFILE" 2>/dev/null || true
    perl -0pi -e 's#https://package-mirror\.liara\.ir//#https://package-mirror.liara.ir/#g' "$LOCKFILE" 2>/dev/null || true
  fi
}

repair_package_lock_exact_url() {
  local bad="$1"
  local fixed="$2"

  if [ -f "$LOCKFILE" ] && [ "$bad" != "$fixed" ]; then
    ensure_lockfile_backup
    BAD_URL="$bad" FIXED_URL="$fixed" perl -0pi -e 's/\Q$ENV{BAD_URL}\E/$ENV{FIXED_URL}/g' "$LOCKFILE" 2>/dev/null || true
  fi
}

extract_failed_urls() {
  local file="$1"
  grep -Eo 'https?://[^ "'\''()<>]+\.tgz' "$file" 2>/dev/null \
    | sed 's/[",)\]]$//' \
    | sort -u
}

extract_failed_pkg_specs() {
  local file="$1"
  grep -Eo 'https?://[^ "'\''()<>]+\.tgz' "$file" 2>/dev/null \
    | sed 's/[",)\]]$//' \
    | sed -E 's#^.*/((@[^/]+/)?[^/]+)/-/[^/]+-([0-9][^/]*)\.tgz$#\1@\3#' \
    | grep -E '.+@[0-9]' \
    | sort -u
}

run_install_once() {
  local reg="$1"

  : > "$LOGFILE"
  timeout "${ATTEMPT_TIMEOUT}s" npm "${INSTALL_ARGS[@]}" --registry="$reg" 2>&1 | tee "$LOGFILE"
  local code="${PIPESTATUS[0]}"
  return "$code"
}

cache_add_url() {
  local url="$1"
  timeout "${CACHE_ADD_TIMEOUT}s" npm cache add "$url" >/dev/null 2>&1
}

cache_add_spec() {
  local spec="$1"
  local reg="$2"
  timeout "${CACHE_ADD_TIMEOUT}s" npm cache add "$spec" --registry="$reg" >/dev/null 2>&1
}

log_broken_url_pair() {
  local bad="$1"
  local fixed="$2"
  printf '%s -> %s\n' "$bad" "$fixed" >> "$BROKEN_URLS_LOG"
}

log_broken_spec() {
  local spec="$1"
  printf '%s\n' "$spec" >> "$BROKEN_SPECS_LOG"
}

rescue_from_log() {
  local file="$1"
  local rescued=1
  local had_any=1

  mapfile -t failed_urls < <(extract_failed_urls "$file")
  mapfile -t failed_specs < <(extract_failed_pkg_specs "$file")

  if [ "${#failed_urls[@]}" -gt 0 ] || [ "${#failed_specs[@]}" -gt 0 ]; then
    had_any=0
  fi

  if [ "$had_any" -ne 0 ]; then
    echo "  no failed tarball URLs found in log"
    return 1
  fi

  echo "  rescuing failed packages..."

  if [ "${#failed_urls[@]}" -gt 0 ]; then
    for bad_url in "${failed_urls[@]}"; do
      fixed_url="$(fix_bad_url "$bad_url")"
      log_broken_url_pair "$bad_url" "$fixed_url"
      repair_package_lock_exact_url "$bad_url" "$fixed_url"

      if [ "$fixed_url" != "$bad_url" ]; then
        echo "  bad:   $bad_url"
        echo "  fixed: $fixed_url"
        if cache_add_url "$fixed_url"; then
          rescued=0
        fi
      fi
    done
  fi

  if [ "${#failed_specs[@]}" -gt 0 ]; then
    for spec in "${failed_specs[@]}"; do
      log_broken_spec "$spec"
      echo "  trying spec across mirrors: $spec"

      for reg in "${REGISTRIES[@]}"; do
        reg="$(normalize_registry "$reg")"
        if cache_add_spec "$spec" "$reg"; then
          rescued=0
          break
        fi
      done
    done
  fi

  repair_package_lock_global
  return "$rescued"
}

prepare_npm_config() {
  local reg="$1"
  npm config set registry "$reg" >/dev/null 2>&1 || true
  npm config set prefer-offline true >/dev/null 2>&1 || true
  npm config delete prefer-online >/dev/null 2>&1 || true
}

: > "$BROKEN_URLS_LOG"
: > "$BROKEN_SPECS_LOG"
repair_package_lock_global

while true; do
  if [ "$(elapsed_seconds)" -ge "$MAX_SECONDS" ]; then
    echo
    echo "TIMEOUT: stopped after ${MAX_SECONDS} seconds"
    exit 1
  fi

  ROUND=$((ROUND + 1))
  echo
  echo "===== round $ROUND (elapsed: $(elapsed_seconds)s / left: $(time_left)s) ====="

  for REG in "${REGISTRIES[@]}"; do
    if [ "$(elapsed_seconds)" -ge "$MAX_SECONDS" ]; then
      echo
      echo "TIMEOUT: stopped after ${MAX_SECONDS} seconds"
      exit 1
    fi

    REG="$(normalize_registry "$REG")"
    echo
    echo ">>> trying registry: $REG"

    prepare_npm_config "$REG"
    repair_package_lock_global

    if run_install_once "$REG"; then
      echo
      echo "SUCCESS with: $REG"
      exit 0
    fi

    CODE="$?"
    echo "FAILED with: $REG (exit=$CODE)"

    rescue_from_log "$LOGFILE" || true

    echo ">>> retrying once immediately after rescue on: $REG"
    prepare_npm_config "$REG"

    if run_install_once "$REG"; then
      echo
      echo "SUCCESS after rescue with: $REG"
      exit 0
    fi

    CODE="$?"
    echo "STILL FAILED with: $REG (exit=$CODE)"
  done

  echo
  echo "all registries failed; retrying in ${DELAY}s..."
  sleep "$DELAY"
done
