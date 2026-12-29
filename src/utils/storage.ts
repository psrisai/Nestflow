import type { Project, UserProfile } from '../types';
import { createInitialProjects, DEFAULT_USER_PROFILES } from '../data/demoData';

const STORAGE_KEY_V1 = 'nestflow_ai_workspace_v1';

export interface WorkspaceSnapshot {
  version: 1;
  storageMode: 'local';
  activeUserId: string;
  activeProjectId: string;
  profiles: UserProfile[];
  projects: Project[];
  savedAt: string;
}

export interface StorageAdapter {
  readonly label: string;
  readonly isCloud: boolean;
  load(): WorkspaceSnapshot;
  save(snapshot: WorkspaceSnapshot): void;
  reset(): WorkspaceSnapshot;
}

function buildDefaultSnapshot(): WorkspaceSnapshot {
  const projects = createInitialProjects(DEFAULT_USER_PROFILES[0].id);
  return {
    version: 1,
    storageMode: 'local',
    activeUserId: DEFAULT_USER_PROFILES[0].id,
    activeProjectId: projects[0].id,
    profiles: DEFAULT_USER_PROFILES,
    projects,
    savedAt: new Date().toISOString(),
  };
}

class LocalStorageAdapter implements StorageAdapter {
  readonly label = 'Local Browser Storage';
  readonly isCloud = false;

  load(): WorkspaceSnapshot {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY_V1);
      if (!raw) {
        const initial = buildDefaultSnapshot();
        this.save(initial);
        return initial;
      }
      const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
      if (
        !parsed ||
        !Array.isArray(parsed.projects) ||
        parsed.projects.length === 0 ||
        !Array.isArray(parsed.profiles) ||
        parsed.profiles.length === 0
      ) {
        const initial = buildDefaultSnapshot();
        this.save(initial);
        return initial;
      }
      const activeProjectId = parsed.projects.some((p) => p.id === parsed.activeProjectId)
        ? (parsed.activeProjectId as string)
        : parsed.projects[0].id;
      const activeUserId = parsed.profiles.some((u) => u.id === parsed.activeUserId)
        ? (parsed.activeUserId as string)
        : parsed.profiles[0].id;

      return {
        version: 1,
        storageMode: 'local',
        activeUserId,
        activeProjectId,
        profiles: parsed.profiles,
        projects: parsed.projects,
        savedAt: parsed.savedAt || new Date().toISOString(),
      };
    } catch {
      return buildDefaultSnapshot();
    }
  }

  save(snapshot: WorkspaceSnapshot): void {
    try {
      window.localStorage.setItem(
        STORAGE_KEY_V1,
        JSON.stringify({ ...snapshot, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore quota errors cleanly without crashing UI
    }
  }

  reset(): WorkspaceSnapshot {
    const fresh = buildDefaultSnapshot();
    this.save(fresh);
    return fresh;
  }
}

export const workspaceStorage: StorageAdapter = new LocalStorageAdapter();
