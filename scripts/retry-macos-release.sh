#!/usr/bin/env bash
set -euo pipefail

mode=$1
run_id=$2
[[ "$run_id" =~ ^[1-9][0-9]*$ ]] || { printf 'Invalid release workflow run ID\n' >&2; exit 1; }
run_api="repos/$GITHUB_REPOSITORY/actions/runs/$run_id"
run=$(gh api "$run_api")
jq -e --arg repository "$GITHUB_REPOSITORY" '
  .head_repository.full_name == $repository and
  .path == ".github/workflows/release-macos.yml" and
  .event == "push" and .run_attempt == 1 and
  (.status != "completed" or .conclusion == "failure") and
  (.head_branch | test("^v[0-9]+[.][0-9]+[.][0-9]+-fork$"))
' <<< "$run" >/dev/null || exit 0

job=$(gh api "$run_api/attempts/1/jobs" --jq '
  first(.jobs[] | select(
    (.name | test("^(macos-hosted / )?(build-macos|package-macos)$")) and
    (.labels | index("macos-15")) != null and
    .conclusion == "cancelled" and (.runner_id // 0) == 0 and (.steps | length) == 0
  ) | [.id, (.check_run_url | split("/") | last)] | @tsv)
')
[[ -n "$job" ]] || exit 0
read -r job_id check_run_id <<< "$job"
allocation_failure=$(gh api --paginate "repos/$GITHUB_REPOSITORY/check-runs/$check_run_id/annotations" --jq '
  .[] | select(.annotation_level == "failure" and
    .message == "The job was not acquired by Runner of type hosted even after multiple attempts") | .message
')
[[ -n "$allocation_failure" ]] || exit 0

case "$mode" in
  dispatch)
    jq -n --arg run_id "$run_id" '{ref:"main", inputs:{run_id:$run_id}}' |
      gh api --method POST "repos/$GITHUB_REPOSITORY/actions/workflows/release-macos-runner-fallback.yml/dispatches" --input - --silent
    ;;
  retry)
    # GitHub accepts a job rerun only after its workflow run finishes.
    if [[ "$(jq -r .status <<< "$run")" != "completed" ]]; then
      gh run watch "$run_id" --repo "$GITHUB_REPOSITORY" --interval 5 --compact
    fi
    current=$(gh api "$run_api" --jq '.status == "completed" and .conclusion == "failure" and .run_attempt == 1')
    [[ "$current" == true ]] || exit 0
    gh api --method POST "repos/$GITHUB_REPOSITORY/actions/jobs/$job_id/rerun" --silent
    ;;
  *) exit 1 ;;
esac
