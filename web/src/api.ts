import type {
  ActorIdentity,
  AiChatCatalog,
  AiChatAttachmentInput,
  AiChatSkill,
  AiChatRun,
  AiChatSandbox,
  AiChatThread,
  AiChatThreadSnapshot,
  AiChatThreadSummary,
  Attachment,
  Comment,
  ComposerCandidatesQuery,
  ComposerCandidatesResponse,
  ComposerRebindRequest,
  ComposerRebindResponse,
  ComposerTurnInput,
  CodexProjectIdentity,
  CodexThreadBinding,
  DevelopmentScan,
  HostContext,
  IssueRelationOrigin,
  IssueRelationType,
  JiraConnection,
  JiraPlan,
  JiraTaskContext,
  Project,
  ProjectAutomationOptions,
  ProjectAutomationPolicy,
  ProjectReadme,
  ProjectReadmeAttachment,
  ProjectSummary,
  Task,
  TaskPlan,
  TaskChangeActivity,
  PanelMetadata,
  TaskDraft,
  TaskStatus,
  TaskUpdate,
  WorkflowSettings,
} from "./types";

const DEFAULT_USER_ACTOR: ActorIdentity = {
  type: "user",
  id: "local-user",
  name: "本地用户",
  avatarUrl: null,
};

let currentUserActor = DEFAULT_USER_ACTOR;
let apiText = (_chinese: string, english: string) => english;
const READ_RETRY_DELAYS_MS = [150, 350] as const;

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

export function setCurrentUserActor(actor?: ActorIdentity) {
  currentUserActor = actor?.type === "user" ? actor : DEFAULT_USER_ACTOR;
}

export function setApiText(text: typeof apiText) {
  apiText = text;
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(body.error?.message ?? apiText(`请求失败（${status}）`, `Request failed (${status})`));
    this.name = "ApiError";
    this.status = status;
    this.code = body.error?.code ?? "REQUEST_FAILED";
    this.details = body.error?.details;
  }
}

export function resolvePanelUrl(path: string): string {
  return new URL(path.replace(/^\//, ""), document.baseURI).href;
}

export function resolvePanelWebSocketUrl(path: string): string {
  const url = new URL(resolvePanelUrl(path));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-Panel-User-Id", currentUserActor.id);
    headers.set("X-Panel-User-Name", encodeURIComponent(currentUserActor.name));
    if (
      currentUserActor.avatarUrl
      && currentUserActor.avatarUrl.length <= 2048
      && (
        currentUserActor.avatarUrl.startsWith("https://")
        || currentUserActor.avatarUrl.startsWith("http://")
        || /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(currentUserActor.avatarUrl)
      )
    ) {
      headers.set("X-Panel-User-Avatar", currentUserActor.avatarUrl);
    }
  }

  let response: Response | undefined;
  const retryDelays = method === "GET" || method === "HEAD" ? READ_RETRY_DELAYS_MS : [];
  for (let attempt = 0; !response; attempt += 1) {
    try {
      response = await fetch(resolvePanelUrl(path), { ...init, headers });
    } catch (error) {
      if (init?.signal?.aborted || isAbortError(error)) throw error;
      const retryDelay = retryDelays[attempt];
      if (retryDelay !== undefined) {
        await new Promise((resolve) => window.setTimeout(resolve, retryDelay));
        continue;
      }
      throw new ApiError(0, {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: apiText(
            "暂时无法连接本地 Panel 服务，已自动重试。请稍后再试；若持续失败，请通过 Panel 重新启动 Codex。",
            "The local Panel service is temporarily unavailable after automatic retries. Try again shortly; if it persists, restart Codex through Panel.",
          ),
        },
      });
    }
  }
  let body: T & ApiErrorBody;
  try {
    body = await response.json() as T & ApiErrorBody;
  } catch (error) {
    if (init?.signal?.aborted || isAbortError(error)) throw error;
    body = {} as T & ApiErrorBody;
  }

  if (!response.ok) throw new ApiError(response.status, body);
  return body;
}

export async function listProjects(signal?: AbortSignal): Promise<Project[]> {
  const data = await request<{ projects: Project[] }>("/api/projects", { signal });
  return data.projects;
}

export async function getJiraConnection(signal?: AbortSignal): Promise<JiraConnection> {
  try {
    const data = await request<{ connection: JiraConnection }>("/api/local/jira-connection", { signal });
    return data.connection;
  } catch (error) {
    if (
      error instanceof ApiError
      && (
        error.code === "LOCAL_COMPANION_REQUIRED"
        || (error.status === 403 && error.code === "LOCAL_ONLY")
        || error.status === 404
      )
    ) {
      return {
        configured: false,
        baseUrl: null,
        authMethod: "basic",
        username: null,
        displayName: null,
        projects: [],
        projectId: "jira-my-tasks",
        lastSyncedAt: null,
        lastAttemptedAt: null,
        lastSuccessfulAt: null,
        syncedIssueCount: 0,
        unknownIssueCount: 0,
        syncError: null,
        autoCompleteEnabled: false,
        autoArchiveEnabled: false,
        insecureHttp: false,
      };
    }
    throw error;
  }
}

export async function configureJiraConnection(input: {
  baseUrl: string;
  authMethod: "basic" | "bearer";
  username: string;
  password: string;
  projects: string[];
  acceptAccountChange?: boolean;
}): Promise<JiraConnection> {
  const data = await request<{ connection: JiraConnection }>("/api/local/jira-connection", {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return data.connection;
}

export async function syncJiraConnection(acceptAccountChange = false): Promise<JiraConnection> {
  const data = await request<{ connection: JiraConnection }>("/api/local/jira-connection/sync", {
    method: "POST",
    ...(acceptAccountChange
      ? { body: JSON.stringify({ acceptAccountChange: true }) }
      : {}),
  });
  return data.connection;
}

export async function saveJiraSettings(settings: {
  autoCompleteEnabled: boolean;
  autoArchiveEnabled: boolean;
}): Promise<typeof settings> {
  const data = await request<{ settings: typeof settings }>("/api/local/jira-settings", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
  return data.settings;
}

export async function getProjectSummary(
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectSummary> {
  return request<ProjectSummary>(
    `/api/local/projects/${encodeURIComponent(projectId)}/summary`,
    { signal },
  );
}

export async function retryProjectSummary(projectId: string): Promise<ProjectSummary> {
  return request<ProjectSummary>(
    `/api/local/projects/${encodeURIComponent(projectId)}/summary`,
    { method: "POST" },
  );
}

export async function getPanelMetadata(signal?: AbortSignal): Promise<PanelMetadata> {
  return request<PanelMetadata>("/api/meta", { signal });
}

export async function getPanelRevision(
  since: number,
  signal?: AbortSignal,
): Promise<{ changed: boolean; revision: number }> {
  const query = new URLSearchParams({ since: String(since) });
  return request<{ changed: boolean; revision: number }>(`/api/revisions?${query}`, { signal });
}

export async function getHostRuntime(signal?: AbortSignal): Promise<HostContext | null> {
  const data = await request<{
    runtime: (Pick<HostContext, "threadId" | "threadRunning" | "threadTodoProgress"> & {
      codexProjectId: string | null;
      codexProjectKind: "local" | "remote" | null;
      codexHostId: string | null;
      workspacePath: string | null;
      updatedAt: number;
    }) | null;
  }>("/api/local/host-runtime", { signal });
  if (!data.runtime) return null;
  const { codexProjectId, codexProjectKind, codexHostId, workspacePath } = data.runtime;
  return {
    threadId: data.runtime.threadId,
    threadRunning: data.runtime.threadRunning,
    threadTodoProgress: data.runtime.threadTodoProgress,
    ...(codexProjectId && codexProjectKind && codexHostId && workspacePath
      ? {
          projectId: codexProjectId,
          workspacePath,
          projects: [{
            id: codexProjectId,
            name: codexProjectId,
            projectKind: codexProjectKind,
            workspacePath,
            hostId: codexHostId,
          }],
        }
      : {}),
  };
}

export async function getCodexThreadProgress(
  threadIds: string[],
  signal?: AbortSignal,
): Promise<Record<string, { completed: number | null; total: number | null; running: boolean } | null>> {
  const query = new URLSearchParams();
  for (const threadId of threadIds) query.append("threadId", threadId);
  const data = await request<{
    progress: Record<string, {
      completed: number | null;
      total: number | null;
      running: boolean;
    } | null>;
  }>(`/api/local/codex-thread-progress?${query}`, { signal });
  return data.progress;
}

export async function publishHostRuntime(context: HostContext): Promise<void> {
  if (!context.threadId || context.threadRunning === undefined) return;
  const project = context.projects?.find((candidate) => candidate.id === context.projectId);
  await request("/api/local/host-runtime", {
    method: "PUT",
    body: JSON.stringify({
      threadId: context.threadId,
      threadRunning: context.threadRunning,
      threadTodoProgress: context.threadTodoProgress ?? null,
      codexProjectId: project?.id ?? null,
      codexProjectKind: project?.projectKind ?? null,
      codexHostId: project?.hostId ?? null,
      workspacePath: project?.workspacePath ?? null,
    }),
  });
}

export async function getWorkflowSettings(signal?: AbortSignal): Promise<WorkflowSettings> {
  const data = await request<{ settings: WorkflowSettings }>("/api/local/workflow-settings", { signal });
  return data.settings;
}

export async function saveWorkflowSettings(settings: WorkflowSettings): Promise<WorkflowSettings> {
  const data = await request<{ settings: WorkflowSettings }>("/api/local/workflow-settings", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
  return data.settings;
}

export async function getAiChatCatalog(
  projectId: string,
  signal?: AbortSignal,
  codexProjectIdentity?: CodexProjectIdentity | null,
): Promise<AiChatCatalog> {
  const query = new URLSearchParams();
  if (codexProjectIdentity) {
    query.set("codexProjectId", codexProjectIdentity.codexProjectId);
    query.set("codexProjectKind", codexProjectIdentity.codexProjectKind);
    query.set("codexHostId", codexProjectIdentity.codexHostId);
    query.set("workspacePath", codexProjectIdentity.workspacePath);
  }
  return request<AiChatCatalog>(
    `/api/local/ai/catalog?projectId=${encodeURIComponent(projectId)}${query.size ? `&${query}` : ""}`,
    { signal },
  );
}

export async function getAiChatComposerCandidates(
  input: ComposerCandidatesQuery,
  signal?: AbortSignal,
): Promise<ComposerCandidatesResponse> {
  const query = new URLSearchParams({
    trigger: input.trigger,
    query: input.query,
  });
  if (input.projectId) query.set("projectId", input.projectId);
  if (input.threadId) query.set("threadId", input.threadId);
  if (input.surface) query.set("surface", input.surface);
  if (input.codexProjectId) query.set("codexProjectId", input.codexProjectId);
  if (input.codexProjectKind) query.set("codexProjectKind", input.codexProjectKind);
  if (input.codexHostId) query.set("codexHostId", input.codexHostId);
  if (input.workspacePath) query.set("workspacePath", input.workspacePath);
  return request<ComposerCandidatesResponse>(`/api/local/ai/composer/candidates?${query}`, { signal });
}

export async function rebindAiChatComposerReferences(
  input: ComposerRebindRequest,
): Promise<ComposerRebindResponse> {
  return request<ComposerRebindResponse>("/api/local/ai/composer/rebind", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function listAiChatThreads(signal?: AbortSignal): Promise<AiChatThread[]> {
  const data = await request<{ threads: AiChatThread[] }>("/api/local/ai/threads", { signal });
  return data.threads;
}

export function aiChatLocalImageUrl(eventId: string, offset: number): string {
  return resolvePanelUrl(
    `/api/local/ai/events/${encodeURIComponent(eventId)}/images/${offset}`,
  );
}

export async function createAiChatThread(input: {
  projectId: string;
  issueId?: string;
  title?: string;
  model?: string;
  reasoningEffort?: string;
  sandbox?: AiChatSandbox;
} & Partial<CodexProjectIdentity>): Promise<AiChatThread> {
  const data = await request<{ thread: AiChatThread }>("/api/local/ai/threads", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.thread;
}

export async function getAiChatThreadSummary(
  threadId: string,
  signal?: AbortSignal,
): Promise<AiChatThreadSummary> {
  return request<AiChatThreadSummary>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}/summary`,
    { signal },
  );
}

export async function getAiChatThread(
  threadId: string,
  signal?: AbortSignal,
): Promise<AiChatThreadSnapshot> {
  return request<AiChatThreadSnapshot>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}`,
    { signal },
  );
}

export async function updateAiChatThread(
  threadId: string,
  input: {
    title?: string;
    issueId?: string | null;
    model?: string;
    reasoningEffort?: string;
    sandbox?: AiChatSandbox;
  },
): Promise<AiChatThread> {
  const data = await request<{ thread: AiChatThread }>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return data.thread;
}

export async function deleteAiChatThread(threadId: string): Promise<void> {
  await request<void>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}`,
    { method: "DELETE" },
  );
}

export async function startAiChatTurn(
  threadId: string,
  input: {
    message: string;
    skillIds?: string[];
    attachments?: AiChatAttachmentInput[];
    dangerFullAccessConfirmed?: boolean;
  },
): Promise<AiChatRun> {
  const data = await request<{ run: AiChatRun }>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}/turns`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.run;
}

export async function startAiChatComposerTurn(
  threadId: string,
  input: ComposerTurnInput,
): Promise<AiChatRun> {
  const data = await request<{ run: AiChatRun }>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}/turns`,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return data.run;
}

export async function interruptAiChatRun(runId: string): Promise<AiChatRun> {
  const data = await request<{ run: AiChatRun }>(
    `/api/local/ai/runs/${encodeURIComponent(runId)}/interrupt`,
    { method: "POST" },
  );
  return data.run;
}

export async function compactAiChatThread(threadId: string): Promise<AiChatThread> {
  const data = await request<{ thread: AiChatThread }>(
    `/api/local/ai/threads/${encodeURIComponent(threadId)}/compact`,
    { method: "POST" },
  );
  return data.thread;
}

export function subscribeAiChatThread(
  threadId: string,
  onHint: (type: "ai.event" | "ai.run") => void,
  onError?: () => void,
): () => void {
  const source = new EventSource(
    resolvePanelUrl(`/api/local/ai/threads/${encodeURIComponent(threadId)}/events`),
  );
  source.addEventListener("ai.event", () => onHint("ai.event"));
  source.addEventListener("ai.run", () => onHint("ai.run"));
  if (onError) source.addEventListener("error", onError);
  return () => source.close();
}

export async function listDeviceWorkspaces(signal?: AbortSignal): Promise<Record<string, string>> {
  try {
    const data = await request<{ workspaces: Record<string, string> }>("/api/device-workspaces", { signal });
    return data.workspaces;
  } catch (error) {
    if (error instanceof ApiError && error.code === "LOCAL_COMPANION_REQUIRED") return {};
    throw error;
  }
}

export async function getProjectReadme(
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectReadme> {
  const data = await request<{ readme: ProjectReadme }>(
    `/api/projects/${encodeURIComponent(projectId)}/readme`,
    { signal },
  );
  return data.readme;
}

export async function saveProjectReadme(
  projectId: string,
  content: string,
  version?: number,
): Promise<ProjectReadme> {
  const data = await request<{ readme: ProjectReadme }>(
    `/api/projects/${encodeURIComponent(projectId)}/readme`,
    {
      method: "PUT",
      body: JSON.stringify({ content, ...(version !== undefined ? { version } : {}) }),
    },
  );
  return data.readme;
}

export async function uploadProjectReadmeAttachment(
  projectId: string,
  file: File,
): Promise<ProjectReadmeAttachment> {
  const data = await request<{ attachment: ProjectReadmeAttachment }>(
    `/api/projects/${encodeURIComponent(projectId)}/readme/attachments`,
    {
      method: "POST",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Taskboard-Filename": encodeURIComponent(file.name),
        "X-Taskboard-Attachment-Kind": "inline",
      },
      body: file,
    },
  );
  return data.attachment;
}

export async function createProject(input: {
  id: string;
  name: string;
  issueKey?: string;
  workspacePath: string | null;
}): Promise<Project> {
  const data = await request<{ project: Project }>("/api/projects", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.project;
}

export async function migrateProjectIssueKey(
  projectId: string,
  issueKey: string,
): Promise<{ project: Project; migratedIssueCount: number }> {
  return request(`/api/projects/${encodeURIComponent(projectId)}/issue-key`, {
    method: "PUT",
    body: JSON.stringify({ issueKey }),
  });
}

export async function createProjectLabel(projectId: string, label: string): Promise<Project> {
  const data = await request<{ project: Project }>(
    `/api/projects/${encodeURIComponent(projectId)}/labels`,
    {
      method: "POST",
      body: JSON.stringify({ label }),
    },
  );
  return data.project;
}

export async function deleteProjectLabel(projectId: string, label: string): Promise<Project> {
  const data = await request<{ project: Project }>(
    `/api/projects/${encodeURIComponent(projectId)}/labels`,
    {
      method: "DELETE",
      body: JSON.stringify({ label }),
    },
  );
  return data.project;
}

export async function deleteProject(projectId: string): Promise<void> {
  await request(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE",
  });
}

export async function getProjectAutomationPolicy(
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectAutomationPolicy> {
  const data = await request<{ policy: ProjectAutomationPolicy }>(
    `/api/local/projects/${encodeURIComponent(projectId)}/automation`,
    { signal },
  );
  return data.policy;
}

export async function saveProjectAutomationPolicy(
  projectId: string,
  options: ProjectAutomationOptions,
): Promise<ProjectAutomationPolicy> {
  const data = await request<{ policy: ProjectAutomationPolicy }>(
    `/api/local/projects/${encodeURIComponent(projectId)}/automation`,
    { method: "PUT", body: JSON.stringify(options) },
  );
  return data.policy;
}

export async function listDevelopmentContexts(
  projectId: string,
  codexProjectId?: string,
  codexThreadId?: string,
  signal?: AbortSignal,
  workspacePath?: string,
): Promise<DevelopmentScan> {
  const query = new URLSearchParams();
  if (codexProjectId) query.set("codexProjectId", codexProjectId);
  if (codexThreadId) query.set("codexThreadId", codexThreadId);
  if (workspacePath) query.set("workspacePath", workspacePath);
  const suffix = query.size > 0 ? `?${query}` : "";
  return request<DevelopmentScan>(
    `/api/projects/${encodeURIComponent(projectId)}/development-contexts${suffix}`,
    { signal },
  );
}

async function listTasksByArchive(
  projectId: string | undefined,
  archived: "true" | "false",
  signal?: AbortSignal,
): Promise<Task[]> {
  const params = new URLSearchParams({ archived });
  if (projectId) params.set("projectId", projectId);
  const data = await request<{ tasks: Task[] }>(`/api/tasks?${params}`, { signal });
  return data.tasks;
}

export function listTasks(projectId?: string, signal?: AbortSignal): Promise<Task[]> {
  return listTasksByArchive(projectId, "false", signal);
}

export async function getTask(taskId: string, signal?: AbortSignal): Promise<Task> {
  const data = await request<{ task: Task }>(
    `/api/tasks/${encodeURIComponent(taskId)}`,
    { signal },
  );
  return data.task;
}

export async function claimTask(taskId: string): Promise<Task> {
  const data = await request<{ task: Task }>(
    `/api/local/tasks/${encodeURIComponent(taskId)}/claim`,
    { method: "POST" },
  );
  return data.task;
}

export async function prepareTaskExecution(taskId: string, useWorktree: boolean): Promise<Record<string, unknown>> {
  return request(`/api/local/tasks/${encodeURIComponent(taskId)}/prepare-execution`, {
    method: "POST",
    body: JSON.stringify({ useWorktree }),
  });
}

export async function prepareTaskPlanning(taskId: string): Promise<Record<string, unknown>> {
  return request(`/api/local/tasks/${encodeURIComponent(taskId)}/prepare-planning`, { method: "POST" });
}

export async function getTaskPlan(taskId: string, signal?: AbortSignal): Promise<TaskPlan | null> {
  const result = await request<{ plan: TaskPlan | null }>(`/api/tasks/${encodeURIComponent(taskId)}/planning`, { signal });
  return result.plan;
}

export async function saveTaskPlan(taskId: string, version: number, spec: string): Promise<TaskPlan> {
  const result = await request<{ plan: TaskPlan }>(`/api/tasks/${encodeURIComponent(taskId)}/planning/spec`, {
    method: "PUT", body: JSON.stringify({ version, spec }),
  });
  return result.plan;
}

export async function getJiraTaskContext(
  taskId: string,
  signal?: AbortSignal,
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(taskId)}/jira-context`,
    { signal },
  );
  return data.context;
}

export async function saveJiraTaskProjects(
  task: Task,
  projectIds: string[],
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(task.id)}/jira-context`,
    {
      method: "PUT",
      body: JSON.stringify({ version: task.version, projectIds }),
    },
  );
  return data.context;
}

export async function confirmJiraPlanSpec(
  jira: Pick<Task, "id" | "version">,
  plan: Pick<JiraPlan, "version" | "spec">,
): Promise<JiraTaskContext> {
  const { context } = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(jira.id)}/jira-planning/spec`,
    {
      method: "PUT",
      body: JSON.stringify({ version: plan.version, spec: plan.spec, reviewedJiraVersion: jira.version }),
    },
  );
  return context;
}

export async function resolveJiraLifecycle(
  taskId: string,
  version: number,
  action: "pause" | "keep" | "rework" | "replan" | "migrate",
  threadId?: string,
  projectId?: string | null,
): Promise<{
  context: JiraTaskContext;
  composerText?: string;
  collaborationMode?: "plan" | "default";
  skills?: Array<Pick<AiChatSkill, "id" | "label" | "path">>;
}> {
  return request<{
    context: JiraTaskContext;
    composerText?: string;
    collaborationMode?: "plan" | "default";
    skills?: Array<Pick<AiChatSkill, "id" | "label" | "path">>;
  }>(
    `/api/tasks/${encodeURIComponent(taskId)}/jira-lifecycle`,
    {
      method: "POST",
      body: JSON.stringify({
        version,
        action,
        ...(threadId ? { threadId } : {}),
        ...(projectId ? { projectId } : {}),
      }),
    },
  );
}

export async function resolveJiraAutoCompletion(
  taskId: string,
  action: "retry" | "accept_remote",
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(taskId)}/jira-auto-complete`,
    { method: "POST", body: JSON.stringify({ action }) },
  );
  return data.context;
}

export async function archiveJiraConversations(
  task: Pick<Task, "id" | "version">,
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(task.id)}/jira-conversation-archive`,
    { method: "POST", body: JSON.stringify({ version: task.version }) },
  );
  return data.context;
}

export async function startSimpleJiraTask(
  task: Pick<Task, "id" | "version">,
  clarification?: string,
  signal?: AbortSignal,
): Promise<{ context: JiraTaskContext; question?: string }> {
  return request<{ context: JiraTaskContext; question?: string }>(
    `/api/tasks/${encodeURIComponent(task.id)}/jira-simple-start`,
    { method: "POST", body: JSON.stringify({ version: task.version, clarification }), signal },
  );
}

export async function startJiraPlanning(
  task: Pick<Task, "id" | "version">,
  threadId?: string,
  projectId?: string | null,
  reuseThread = false,
): Promise<{
  context: JiraTaskContext;
  composerText?: string;
  collaborationMode?: "plan" | "default";
  skills?: Array<Pick<AiChatSkill, "id" | "label" | "path">>;
}> {
  return request<{
    context: JiraTaskContext;
    composerText?: string;
    collaborationMode?: "plan" | "default";
    skills?: Array<Pick<AiChatSkill, "id" | "label" | "path">>;
  }>(
    `/api/tasks/${encodeURIComponent(task.id)}/jira-planning`,
    {
      method: "POST",
      body: JSON.stringify({
        version: task.version,
        ...(threadId ? { threadId } : {}),
        ...(projectId ? { projectId } : {}),
        ...(reuseThread ? { reuseThread: true } : {}),
      }),
    },
  );
}

export async function setJiraSharedExecution(
  task: Pick<Task, "id" | "version">,
  threadId: string,
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(task.id)}/jira-shared-execution`,
    { method: "POST", body: JSON.stringify({ version: task.version, threadId }) },
  );
  return data.context;
}

export async function addJiraTaskLink(
  jiraTask: Pick<Task, "id" | "version">,
  taskId: string,
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(jiraTask.id)}/jira-links/${encodeURIComponent(taskId)}`,
    { method: "POST", body: JSON.stringify({ version: jiraTask.version }) },
  );
  return data.context;
}

export async function removeJiraTaskLink(
  jiraTask: Pick<Task, "id" | "version">,
  taskId: string,
): Promise<JiraTaskContext> {
  const data = await request<{ context: JiraTaskContext }>(
    `/api/tasks/${encodeURIComponent(jiraTask.id)}/jira-links/${encodeURIComponent(taskId)}`,
    { method: "DELETE", body: JSON.stringify({ version: jiraTask.version }) },
  );
  return data.context;
}

export function listArchivedTasks(projectId?: string, signal?: AbortSignal): Promise<Task[]> {
  return listTasksByArchive(projectId, "true", signal);
}

export async function createTask(projectId: string, draft: TaskDraft, threadId?: string): Promise<Task> {
  const data = await request<{ task: Task }>("/api/tasks", {
    method: "POST",
    body: JSON.stringify({ projectId, ...draft, ...(threadId ? { threadId } : {}) }),
  });
  return data.task;
}

export async function updateTask(task: Task, draft: TaskUpdate, threadId?: string, threadBinding?: CodexThreadBinding): Promise<Task> {
  const data = await request<{ task: Task }>(`/api/tasks/${encodeURIComponent(task.id)}`, {
    method: "PATCH",
    body: JSON.stringify({ version: task.version, ...draft, ...(threadId ? { threadId } : {}), ...(threadBinding ? { threadBinding } : {}) }),
  });
  return data.task;
}

export async function moveTask(
  task: Task,
  status: TaskStatus,
  sortOrder?: number,
  threadBinding?: CodexThreadBinding | null,
  threadId?: string,
): Promise<Task> {
  const data = await request<{ task: Task }>(
    `/api/tasks/${encodeURIComponent(task.id)}/move`,
    {
      method: "POST",
      body: JSON.stringify({
        version: task.version,
        status,
        ...(sortOrder === undefined ? {} : { sortOrder }),
        ...(threadBinding === undefined ? {} : { threadBinding }),
        ...(threadId ? { threadId } : {}),
      }),
    },
  );
  return data.task;
}

export async function archiveTask(task: Task, threadId?: string): Promise<Task> {
  const data = await request<{ task: Task }>(
    `/api/tasks/${encodeURIComponent(task.id)}/archive`,
    {
      method: "POST",
      body: JSON.stringify({ version: task.version, ...(threadId ? { threadId } : {}) }),
    },
  );
  return data.task;
}

export async function restoreTask(task: Task, threadId?: string): Promise<Task> {
  const data = await request<{ task: Task }>(
    `/api/tasks/${encodeURIComponent(task.id)}/restore`,
    {
      method: "POST",
      body: JSON.stringify({ version: task.version, ...(threadId ? { threadId } : {}) }),
    },
  );
  return data.task;
}

export async function deleteArchivedTask(task: Task): Promise<void> {
  await request(`/api/tasks/${encodeURIComponent(task.id)}`, {
    method: "DELETE",
    body: JSON.stringify({ version: task.version }),
  });
}

export async function addTaskRelation(
  task: Task,
  type: IssueRelationType,
  relatedTaskId: string,
  threadId?: string,
  origin?: IssueRelationOrigin,
): Promise<{ task: Task; relatedTask: Task }> {
  return request<{ task: Task; relatedTask: Task }>(
    `/api/tasks/${encodeURIComponent(task.id)}/relations/${type}/${encodeURIComponent(relatedTaskId)}`,
    {
      method: "POST",
      body: JSON.stringify({
        version: task.version,
        ...(origin ? { origin } : {}),
        ...(threadId ? { threadId } : {}),
      }),
    },
  );
}

export async function removeTaskRelation(
  task: Task,
  type: IssueRelationType,
  relatedTaskId: string,
  threadId?: string,
  origin?: IssueRelationOrigin,
): Promise<{ task: Task; relatedTask: Task }> {
  return request<{ task: Task; relatedTask: Task }>(
    `/api/tasks/${encodeURIComponent(task.id)}/relations/${type}/${encodeURIComponent(relatedTaskId)}`,
    {
      method: "DELETE",
      body: JSON.stringify({
        version: task.version,
        ...(origin ? { origin } : {}),
        ...(threadId ? { threadId } : {}),
      }),
    },
  );
}

export async function listComments(taskId: string, signal?: AbortSignal): Promise<Comment[]> {
  const data = await request<{ comments: Comment[] }>(
    `/api/tasks/${encodeURIComponent(taskId)}/comments`,
    { signal },
  );
  return data.comments;
}

export async function listTaskActivities(
  taskId: string,
  signal?: AbortSignal,
): Promise<TaskChangeActivity[]> {
  const data = await request<{ activities: TaskChangeActivity[] }>(
    `/api/tasks/${encodeURIComponent(taskId)}/activities`,
    { signal },
  );
  return data.activities;
}

export async function createComment(
  taskId: string,
  body: string,
  threadId?: string,
  threadBinding?: CodexThreadBinding | null,
): Promise<Comment> {
  const data = await request<{ comment: Comment }>(
    `/api/tasks/${encodeURIComponent(taskId)}/comments`,
    {
      method: "POST",
      body: JSON.stringify({
        body,
        ...(threadId ? { threadId } : {}),
        ...(threadBinding === undefined ? {} : { threadBinding }),
      }),
    },
  );
  return data.comment;
}

export async function updateComment(comment: Comment, body: string, threadId?: string): Promise<Comment> {
  const data = await request<{ comment: Comment }>(
    `/api/comments/${encodeURIComponent(comment.id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ version: comment.version, body, ...(threadId ? { threadId } : {}) }),
    },
  );
  return data.comment;
}

export async function deleteComment(comment: Comment, threadId?: string): Promise<void> {
  await request(`/api/comments/${encodeURIComponent(comment.id)}`, {
    method: "DELETE",
    body: JSON.stringify({ version: comment.version, ...(threadId ? { threadId } : {}) }),
  });
}

export async function listAttachments(taskId: string, signal?: AbortSignal): Promise<Attachment[]> {
  const data = await request<{ attachments: Attachment[] }>(
    `/api/tasks/${encodeURIComponent(taskId)}/attachments`,
    { signal },
  );
  return data.attachments;
}

export async function uploadAttachment(
  taskId: string,
  file: File,
  kind: Attachment["kind"],
): Promise<Attachment> {
  const data = await request<{ attachment: Attachment }>(
    `/api/tasks/${encodeURIComponent(taskId)}/attachments`,
    {
      method: "POST",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Panel-Filename": encodeURIComponent(file.name),
        "X-Panel-Attachment-Kind": kind,
      },
      body: file,
    },
  );
  return data.attachment;
}

export async function uploadCommentAttachment(
  commentId: string,
  file: File,
  kind: Attachment["kind"],
): Promise<Attachment> {
  const data = await request<{ attachment: Attachment }>(
    `/api/comments/${encodeURIComponent(commentId)}/attachments`,
    {
      method: "POST",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        "X-Panel-Filename": encodeURIComponent(file.name),
        "X-Panel-Attachment-Kind": kind,
      },
      body: file,
    },
  );
  return data.attachment;
}

export async function deleteAttachment(attachment: Attachment): Promise<void> {
  await request(`/api/attachments/${encodeURIComponent(attachment.id)}`, {
    method: "DELETE",
  });
}

export function attachmentContentUrl(attachment: { id: string }): string {
  return `api/attachments/${encodeURIComponent(attachment.id)}/content`;
}

export function attachmentContentPath(attachment: Attachment): string {
  return attachmentContentUrl(attachment);
}

export function attachmentDownloadUrl(attachment: Attachment): string {
  return `api/attachments/${encodeURIComponent(attachment.id)}/download`;
}

export function resolvePersistedAttachmentUrl(value: string): string {
  if (/^\/?api\/attachments\/[^/?#]+\/content$/.test(value)) {
    return resolvePanelUrl(value);
  }
  try {
    const url = new URL(value);
    const match = url.pathname.match(/\/api\/attachments\/([^/]+)\/content$/);
    if (url.protocol === "http:" && url.hostname === "127.0.0.1" && match) {
      return resolvePanelUrl(`/api/attachments/${match[1]}/content`);
    }
  } catch {
    return value;
  }
  return value;
}

export function markdownIncludesAttachment(markdown: string, attachment: Attachment): boolean {
  return markdown.includes(`api/attachments/${encodeURIComponent(attachment.id)}/content`);
}
