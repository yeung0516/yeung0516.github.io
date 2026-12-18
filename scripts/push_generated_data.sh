#!/usr/bin/env bash
# Publish generated data files to origin/main.
#
# Scheduled workflows share main and often finish together. A plain
# `git pull --rebase` fetches every remote branch, so the pull can take
# long enough for main to move before push (airport run 50175827063,
# stock run 50112060083). Replaying a generated JSON snapshot with rebase
# also conflicts, and `bash -e` then exits before any retry (HK map run
# 50160615885, conflict against 5c8b39dd2).
#
# Each attempt fetches only main, checks out that tip, and copies this
# run's snapshot back on top. These files are owned by the calling
# workflow; other workflows' files on the new tip are left as they are.
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: push_generated_data.sh <commit-subject> <file> [file...]" >&2
  exit 2
fi

message="$1"
shift
files=("$@")

for f in "${files[@]}"; do
  if [ ! -f "$f" ]; then
    echo "missing generated file: $f" >&2
    exit 1
  fi
done

git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

snapshot="$(mktemp -d)"
trap 'rm -rf "$snapshot"' EXIT
for f in "${files[@]}"; do
  mkdir -p "$snapshot/$(dirname "$f")"
  cp "$f" "$snapshot/$f"
done

# Checkout is shallow (fetch-depth 1). Update only main so a retry does
# not download every stale branch.
fetch_main() {
  git fetch --depth=1 origin +refs/heads/main:refs/remotes/origin/main
}

restore_snapshot() {
  local f
  for f in "${files[@]}"; do
    mkdir -p "$(dirname "$f")"
    cp "$snapshot/$f" "$f"
  done
}

max_attempts=5
fetch_main
for attempt in $(seq 1 "$max_attempts"); do
  git reset --hard origin/main
  restore_snapshot
  git add -- "${files[@]}"
  if git diff --cached --quiet; then
    echo "No changes to commit"
    exit 0
  fi
  git commit -m "$message"
  if git push origin HEAD:main; then
    echo "Pushed on attempt $attempt"
    exit 0
  fi
  echo "Push rejected (attempt $attempt/$max_attempts)"
  if [ "$attempt" -eq "$max_attempts" ]; then
    echo "Push failed after $max_attempts attempts" >&2
    exit 1
  fi
  # Jitter keeps concurrent workflows from retrying in lockstep.
  sleep $((attempt * 2 + RANDOM % 3))
  fetch_main
done
