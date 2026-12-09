#!/usr/bin/env bash
set -euo pipefail

actions_api="repos/$GITHUB_REPOSITORY/actions"
release_sha=$(git rev-parse HEAD)
git merge-base --is-ancestor "$release_sha" origin/main
run_id=$(gh api --method POST "$actions_api/workflows/release-macos.yml/dispatches" \
  -H 'X-GitHub-Api-Version: 2022-11-28' -f "ref=$GITHUB_REF_NAME" \
  -f "inputs[release_build_number]=$GITHUB_RUN_NUMBER" -F return_run_details=true --jq '.workflow_run_id')
[[ "$run_id" =~ ^[1-9][0-9]*$ ]]
run_api="$actions_api/runs/$run_id"
trap 'gh api --method POST "$run_api/cancel" --silent || printf "::warning::Could not cancel physical Mac run %s\n" "$run_id"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
printf 'Physical Mac run: %s/%s/actions/runs/%s\n' "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$run_id"

release_artifact="macos-release-$release_sha"
queued_job=build-macos
queue_deadline=$((SECONDS + 120))
deadline=$((SECONDS + 125 * 60))
while (( SECONDS < deadline )); do
  if ! run=$(gh api "$run_api" 2>&1); then
    # Dispatch can return a run ID before the run is visible to the API.
    if [[ "$run" == *"HTTP 404"* && "$queued_job" == build-macos ]] && (( SECONDS < queue_deadline )); then
      sleep 15
      continue
    fi
    printf '%s\n' "$run" >&2
    exit 1
  fi
  if [[ "$(jq -r .head_sha <<< "$run")" != "$release_sha" ]]; then
    printf '::warning::Physical Mac run %s resolved to a different commit\n' "$run_id"
    exit 1
  fi
  if [[ "$(jq -r .status <<< "$run")" == completed ]]; then
    trap - EXIT
    if [[ "$(jq -r .conclusion <<< "$run")" == success ]] &&
       [[ "$(gh api --method GET "$run_api/artifacts" -f "name=$release_artifact" --jq 'any(.artifacts[]; .expired == false and .size_in_bytes > 0)')" == true ]]; then
      printf 'run_id=%s\n' "$run_id" >> "$GITHUB_OUTPUT"
    else
      printf '::warning::Physical Mac run %s did not return release assets. Using a GitHub-hosted Mac.\n' "$run_id"
    fi
    exit 0
  fi

  # shellcheck disable=SC2016 # jq owns $next.
  waiting=$(gh api "$run_api/jobs" --jq '
    [.jobs[] | select(.name == "build-macos" or .name == "package-macos")] |
    (if any(.name == "build-macos" and .conclusion == "success") then "package-macos" else "build-macos" end) as $next |
    if any(.name == $next and (.status == "in_progress" or .status == "completed")) then "" else $next end
  ')
  if [[ "$waiting" != "$queued_job" ]]; then
    queued_job=$waiting
    queue_deadline=$((SECONDS + 120))
  fi
  if [[ -n "$queued_job" ]] && (( SECONDS >= queue_deadline )); then
    printf '::warning::Physical Mac did not take %s in 2 minutes. Using a GitHub-hosted Mac.\n' "$queued_job"
    exit 0
  fi
  sleep 15
done
printf '::warning::Physical Mac run %s timed out. Using a GitHub-hosted Mac.\n' "$run_id"
