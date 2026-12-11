import { setTimeout as delay } from "node:timers/promises";
import { gh, releaseRepository } from "./upload-local-release.mjs";

const actionsUrl = `https://github.com/${releaseRepository}/actions`;
const pollInterval = 15_000;

function actionsGet(endpoint) {
  return JSON.parse(gh(["api", "--hostname", "github.com", `repos/${releaseRepository}/actions/${endpoint}`], true));
}

function releaseRun(workflow, event, tag, commit) {
  const query = new URLSearchParams({ event, branch: tag, head_sha: commit });
  const { workflow_runs: runs } = actionsGet(`workflows/${workflow}/runs?${query}`);
  return runs.find(run => run.path === `.github/workflows/${workflow}`
    && run.event === event && run.head_repository?.full_name === releaseRepository
    && run.head_branch === tag && run.head_sha === commit);
}

export async function waitForWindowsArtifact(tag, commit) {
  const workflow = "release-macos.yml";
  const waitMinutes = 120;
  const artifactName = `windows-release-${commit}`;
  const artifactQuery = new URLSearchParams({ name: artifactName });
  const deadline = Date.now() + waitMinutes * 60_000;
  let runUrl = `${actionsUrl}/workflows/${workflow}`;
  let previousRunId;

  console.log(`Waiting for the Windows build for ${tag} (${runUrl})`);
  while (Date.now() < deadline) {
    const run = releaseRun(workflow, "push", tag, commit);

    if (run) {
      const runId = String(run.id);
      const endpoint = `runs/${runId}`;
      runUrl = `${actionsUrl}/${endpoint}`;
      if (previousRunId !== runId) {
        console.log(`Windows build workflow found (${runUrl})`);
        previousRunId = runId;
      }

      const { artifacts } = actionsGet(`${endpoint}/artifacts?${artifactQuery}`);
      if (artifacts.some(artifact => artifact.name === artifactName && artifact.expired === false)) {
        console.log(`Windows build artifact ready (${artifactName})`);
        return runId;
      }
      if (run.status === "completed") {
        const { jobs } = actionsGet(`${endpoint}/jobs?filter=latest`);
        const job = jobs.find(candidate => candidate.name === "build-windows");
        const conclusion = job?.conclusion ?? run.conclusion ?? run.status;
        throw new Error(`Windows build finished (${conclusion}) without an available ${artifactName} artifact. See ${job?.html_url ?? runUrl}`);
      }
    }

    await delay(pollInterval);
  }

  throw new Error(`Timed out after ${waitMinutes} minutes waiting for the Windows build for ${tag}. See ${runUrl}`);
}

export async function waitForReleaseFollowUp(tag, commit) {
  const workflow = "release-follow-up.yml";
  const waitMinutes = 30;
  const deadline = Date.now() + waitMinutes * 60_000;
  let runUrl = `${actionsUrl}/workflows/${workflow}`;
  console.log(`Waiting for version sync and Telegram for ${tag} (${runUrl})`);
  while (Date.now() < deadline) {
    const run = releaseRun(workflow, "release", tag, commit);
    if (run) {
      runUrl = `${actionsUrl}/runs/${run.id}`;
      if (run.status === "completed") {
        const { jobs } = actionsGet(`runs/${run.id}/jobs?filter=latest`);
        const sync = jobs.find(job => job.name === "sync-version")?.conclusion ?? "unconfirmed";
        const steps = jobs.flatMap(job => job.steps ?? []);
        const notification = name => steps.find(step => step.name === name)?.conclusion ?? "unconfirmed";
        return {
          url: runUrl,
          sync,
          personal: notification("Send personal notification"),
          channel: notification("Send channel announcement"),
        };
      }
    }
    await delay(pollInterval);
  }
  throw new Error(`Timed out after ${waitMinutes} minutes waiting for release follow-up for ${tag}. See ${runUrl}`);
}
