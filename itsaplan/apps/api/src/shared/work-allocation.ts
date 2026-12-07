// The allocation of a work item: who handed it out (one user, or none) and who works
// on it (any number, in the order they were added). The two are independent: a
// write to one never touches the other.
//
// An issue and an initiative also keep a single field (assignee_user_id,
// owner_user_id) that everything older reads. It mirrors the first worker, so the
// rules below take both the worker list and that single field as input and produce
// a consistent pair:
//
// - workerUserIds replaces the list. The mirrored user stays first if still listed;
//   otherwise the first of the new list takes over.
// - primaryUserId (the old single field) adds that user to the list and makes them
//   first; null removes the current first worker and the next one moves up.
// - Both present: the list is applied first, then the single field.
export interface WorkAllocation {
  primaryUserId: string | null;
  workerUserIds: string[];
}

export interface WorkAllocationPatch {
  workerUserIds?: string[];
  primaryUserId?: string | null;
}

export function reconcileWorkers(
  current: WorkAllocation,
  patch: WorkAllocationPatch,
): WorkAllocation {
  let workers = [...current.workerUserIds];
  let primary = current.primaryUserId;
  if (patch.workerUserIds !== undefined) {
    workers = [...new Set(patch.workerUserIds)];
    if (primary !== null && workers.includes(primary)) {
      workers = [primary, ...workers.filter((id) => id !== primary)];
    } else {
      primary = workers[0] ?? null;
    }
  }
  if (patch.primaryUserId !== undefined) {
    if (patch.primaryUserId === null) {
      if (primary !== null) workers = workers.filter((id) => id !== primary);
      primary = workers[0] ?? null;
    } else {
      primary = patch.primaryUserId;
      workers = [primary, ...workers.filter((id) => id !== primary)];
    }
  }
  return { primaryUserId: primary, workerUserIds: workers };
}

export function diffWorkers(
  before: string[],
  after: string[],
): { added: string[]; removed: string[] } {
  return {
    added: after.filter((id) => !before.includes(id)),
    removed: before.filter((id) => !after.includes(id)),
  };
}

export function sameWorkers(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
