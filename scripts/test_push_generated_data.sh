#!/usr/bin/env bash
# Local race tests for scripts/push_generated_data.sh. No network.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
script="$root/scripts/push_generated_data.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

new_bare() {
  git init --bare -b main "$1" >/dev/null
}

file_url() {
  printf 'file://%s' "$1"
}

seed_clone() {
  local remote="$1" work="$2"
  git init -b main "$work" >/dev/null
  git -C "$work" config user.name "seed"
  git -C "$work" config user.email "seed@example.com"
  git -C "$work" remote add origin "$(file_url "$remote")"
}

commit_file() {
  local work="$1" path="$2" content="$3" message="$4"
  mkdir -p "$work/$(dirname "$path")"
  printf '%s\n' "$content" > "$work/$path"
  git -C "$work" add -- "$path"
  git -C "$work" commit -m "$message" >/dev/null
}

shallow_clone() {
  git clone --depth 1 "$(file_url "$1")" "$2" >/dev/null
  [ "$(git -C "$2" rev-parse --is-shallow-repository)" = "true" ] || fail "clone was not shallow: $2"
}

assert_file() {
  local work="$1" path="$2" expected="$3"
  local actual
  actual="$(cat "$work/$path")"
  [ "$actual" = "$expected" ] || fail "$path: expected [$expected] got [$actual]"
}

run_push() {
  local work="$1"
  shift
  (cd "$work" && bash "$script" "$@")
}

echo "test: publishes a snapshot and leaves other files alone"
remote="$tmp/basic.git"
work="$tmp/basic"
new_bare "$remote"
seed="$(mktemp -d)"
seed_clone "$remote" "$seed"
commit_file "$seed" data/a.json "v1" "seed"
commit_file "$seed" notes.txt "keep" "notes"
git -C "$seed" push origin main >/dev/null
# A decoy branch must not be fetched.
git -C "$seed" checkout -b decoy >/dev/null
git -C "$seed" push origin decoy >/dev/null
shallow_clone "$remote" "$work"
printf '%s\n' "snapshot" > "$work/data/a.json"
run_push "$work" "Update data" data/a.json
check="$(mktemp -d)"
git clone "$(file_url "$remote")" "$check" >/dev/null
assert_file "$check" data/a.json "snapshot"
assert_file "$check" notes.txt "keep"
if git -C "$work" rev-parse --verify refs/remotes/origin/decoy >/dev/null 2>&1; then
  fail "fetched decoy branch"
fi
rm -rf "$seed" "$check"

echo "test: no commit when the snapshot matches main"
remote="$tmp/noop.git"
work="$tmp/noop"
new_bare "$remote"
seed="$(mktemp -d)"
seed_clone "$remote" "$seed"
commit_file "$seed" data/a.json "same" "seed"
git -C "$seed" push origin main >/dev/null
before="$(git -C "$seed" rev-parse HEAD)"
shallow_clone "$remote" "$work"
out="$(run_push "$work" "Update data" data/a.json)"
printf '%s\n' "$out" | grep -q "No changes to commit" || fail "expected no-change message, got: $out"
after="$(git --git-dir="$remote" rev-parse HEAD)"
[ "$before" = "$after" ] || fail "noop created a commit"
rm -rf "$seed"

echo "test: replays onto a main tip that rewrote the same file"
remote="$tmp/race.git"
work="$tmp/race"
new_bare "$remote"
seed="$(mktemp -d)"
other="$tmp/other"
seed_clone "$remote" "$seed"
commit_file "$seed" data/a.json "v1" "seed"
commit_file "$seed" notes.txt "keep" "notes"
git -C "$seed" push origin main >/dev/null
shallow_clone "$remote" "$work"
printf '%s\n' "snapshot" > "$work/data/a.json"
# Another workflow lands a conflicting rewrite plus its own file.
git clone "$(file_url "$remote")" "$other" >/dev/null
git -C "$other" config user.name "other"
git -C "$other" config user.email "other@example.com"
commit_file "$other" data/a.json "upstream-rewrite" "other data"
commit_file "$other" notes.txt "from-other" "other notes"
git -C "$other" push origin main >/dev/null
run_push "$work" "Update data" data/a.json
check="$(mktemp -d)"
git clone "$(file_url "$remote")" "$check" >/dev/null
assert_file "$check" data/a.json "snapshot"
assert_file "$check" notes.txt "from-other"
rm -rf "$seed" "$other" "$check"

echo "test: retries after the first push is rejected"
remote="$tmp/retry.git"
work="$tmp/retry"
new_bare "$remote"
seed="$(mktemp -d)"
seed_clone "$remote" "$seed"
commit_file "$seed" data/a.json "v1" "seed"
git -C "$seed" push origin main >/dev/null
cat > "$remote/hooks/pre-receive" <<'EOF'
#!/bin/bash
marker="$(dirname "$0")/../reject-once"
if [ ! -f "$marker" ]; then
  touch "$marker"
  echo "reject once" >&2
  exit 1
fi
exit 0
EOF
chmod +x "$remote/hooks/pre-receive"
shallow_clone "$remote" "$work"
printf '%s\n' "snapshot" > "$work/data/a.json"
out="$(run_push "$work" "Update data" data/a.json)"
printf '%s\n' "$out" | grep -q "Push rejected (attempt 1/5)" || fail "expected a rejected first push, got: $out"
printf '%s\n' "$out" | grep -q "Pushed on attempt 2" || fail "expected success on attempt 2, got: $out"
check="$(mktemp -d)"
git clone "$(file_url "$remote")" "$check" >/dev/null
assert_file "$check" data/a.json "snapshot"
rm -rf "$seed" "$check"

echo "test: refuses a missing file"
remote="$tmp/missing.git"
work="$tmp/missing"
new_bare "$remote"
seed="$(mktemp -d)"
seed_clone "$remote" "$seed"
commit_file "$seed" data/a.json "v1" "seed"
git -C "$seed" push origin main >/dev/null
shallow_clone "$remote" "$work"
if run_push "$work" "Update data" data/nope.json >/dev/null 2>"$tmp/missing.err"; then
  fail "missing file should fail"
fi
grep -q "missing generated file" "$tmp/missing.err" || fail "expected missing-file error"
rm -rf "$seed"

echo "all push_generated_data tests passed"
