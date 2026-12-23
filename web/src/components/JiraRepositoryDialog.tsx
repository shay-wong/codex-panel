import { useState } from "react";

import { useTaskboardI18n } from "../i18n";
import type { Project } from "../types";
import { LinearIcon } from "./LinearIcon";
import { ProjectSelectionMenu } from "./ProjectSelectionMenu";

export function JiraRepositoryDialog({
  projects,
  title,
  hint,
  disabled,
  onClose,
  onSelect,
}: {
  projects: Project[];
  title: string;
  hint: string;
  disabled?: boolean;
  onClose: () => void;
  onSelect: (project: Project) => void;
}) {
  const { text } = useTaskboardI18n();
  const [search, setSearch] = useState("");

  return (
    <div className="delete-backdrop jira-manager-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !disabled) onClose();
    }}>
      <div
        className="jira-manager-dialog jira-planning-project-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <div>
            <h2>{title}</h2>
            <p>{text("新对话会在所选项目下创建", "The new conversation will be created in this project")}</p>
          </div>
          <button
            type="button"
            aria-label={text("关闭", "Close")}
            disabled={disabled}
            onClick={onClose}
          ><LinearIcon name="close" /></button>
        </header>
        <div className="jira-planning-project-body">
          <ProjectSelectionMenu
            ariaLabel={title}
            items={projects}
            selectedIds={new Set<string>()}
            searchValue={search}
            searchLabel={text("按名称筛选仓库", "Filter repositories by name")}
            searchPlaceholder={text("筛选仓库…", "Filter repositories…")}
            clearSearchLabel={text("清除仓库筛选", "Clear repository filter")}
            emptyMessage={text("没有匹配仓库", "No matching repositories")}
            disabled={disabled}
            onSearchChange={setSearch}
            onSelect={onSelect}
          />
        </div>
        <footer>
          <span>{hint}</span>
          <button className="button secondary" type="button" disabled={disabled} onClick={onClose}>
            {text("取消", "Cancel")}
          </button>
        </footer>
      </div>
    </div>
  );
}
