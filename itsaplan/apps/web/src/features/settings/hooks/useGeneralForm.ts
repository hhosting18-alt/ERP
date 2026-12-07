'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import type { Assignee, ProjectDetail } from '@/lib/api/endpoints/projects';
import { useUpdateProject } from '@/services/projects.service';
import { usePermissions } from '@/hooks/usePermissions';

export interface GeneralForm {
  key: string;
  name: string;
  description: string;
  // Who handed the project out and who works on it. Independent: saving one leaves
  // the other as it is.
  // Everyone who handed it out (Zescorp, 0134); the first mirrors assignedByUserId.
  assignerUserIds: string[];
  workerUserIds: string[];
  members: Assignee[];
  setName: (v: string) => void;
  setDescription: (v: string) => void;
  setAssignerUserIds: (v: string[]) => void;
  setWorkerUserIds: (v: string[]) => void;
  // Only an owner may edit; others see the current values read-only.
  editable: boolean;
  saving: boolean;
  canSave: boolean;
  save: () => Promise<void>;
}

// Form state for the General settings page: the project name and description. The
// key is read-only. Shared between the header Save button and the body fields, so
// it lives in a hook and is threaded into both.
export function useGeneralForm(project: ProjectDetail): GeneralForm {
  const t = useTranslations('settings.general');
  const { isOwner } = usePermissions();
  const {
    key,
    name: savedName,
    description: savedDescription,
    assignerUserIds: savedAssigners,
    workerUserIds: savedWorkers,
  } = project.project;
  const updateProject = useUpdateProject();

  const [name, setName] = useState(savedName);
  const [description, setDescription] = useState(savedDescription);
  const [assignerUserIds, setAssignerUserIds] = useState<string[]>(savedAssigners);
  const [workerUserIds, setWorkerUserIds] = useState<string[]>(savedWorkers);

  const trimmedName = name.trim();
  const workersDirty =
    workerUserIds.length !== savedWorkers.length ||
    workerUserIds.some((id, i) => id !== savedWorkers[i]);
  const assignersDirty =
    assignerUserIds.length !== savedAssigners.length ||
    assignerUserIds.some((id, i) => id !== savedAssigners[i]);
  const dirty =
    trimmedName !== savedName ||
    description !== savedDescription ||
    assignersDirty ||
    workersDirty;
  const canSave = isOwner && trimmedName.length > 0 && dirty && !updateProject.isPending;

  // Only what changed is sent, so a save never rewrites the field it did not touch.
  async function save() {
    await updateProject.mutateAsync({
      projectKey: key,
      patch: {
        name: trimmedName,
        description,
        ...(assignersDirty ? { assignerUserIds } : {}),
        ...(workersDirty ? { workerUserIds } : {}),
      },
    });
    toast.success(t('saved'));
  }

  return {
    key,
    name,
    description,
    assignerUserIds,
    workerUserIds,
    members: project.assignees.filter((a) => a.kind === 'member'),
    setName,
    setDescription,
    setAssignerUserIds,
    setWorkerUserIds,
    editable: isOwner,
    saving: updateProject.isPending,
    canSave,
    save,
  };
}
