import { z } from 'zod';
import { snapshotSchema, workspaceSchema } from './model';
import { demoWorkspace } from './demo';
import type { Snapshot, Workspace } from './model';

const key = 'smart-estimate-v1';
const dataSchema = z.object({ workspace: workspaceSchema, history: z.array(snapshotSchema).max(12) });

export function loadState(storage: Pick<Storage, 'getItem'>) {
  try {
    const value = storage.getItem(key);
    if (value) {
      const parsed = dataSchema.safeParse(JSON.parse(value));
      if (parsed.success) return parsed.data;
    }
  } catch { /* A blocked or invalid storage is treated as empty. */ }
  return { workspace: demoWorkspace(), history: [] as Snapshot[] };
}

export function persist(storage: Pick<Storage, 'setItem'>, workspace: Workspace, history: Snapshot[]) {
  storage.setItem(key, JSON.stringify({ workspace, history }));
}

export function addSnapshot(history: Snapshot[], workspace: Workspace, date = new Date(), id: string = crypto.randomUUID()) {
  const snapshots = [{ id, date: date.toISOString(), workspace: structuredClone(workspace) }, ...history].slice(0, 12);
  // Leave enough browser-storage room for the current draft.
  while (snapshots.length > 1 && JSON.stringify(snapshots).length > 1_700_000) snapshots.pop();
  return snapshots;
}
