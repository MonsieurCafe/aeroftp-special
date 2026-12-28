// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import type { FolderMergeAction } from '../components/FolderOverwriteDialog';

export type FileExistsSettingAction =
  | 'ask'
  | 'overwrite'
  | 'skip'
  | 'rename'
  | 'resume'
  | 'overwrite_if_newer'
  | 'overwrite_if_different'
  | 'skip_if_identical';

/**
 * Session-only conflict handling override selected in the Transfer Queue panel.
 * Always resets to 'default' at session start and is never persisted to settings.
 */
export type QueueConflictPolicy =
  | 'default'
  | 'ask'
  | 'skip'
  | 'overwrite'
  | 'merge_skip'
  | 'merge_newer';

export const QUEUE_CONFLICT_POLICIES: readonly QueueConflictPolicy[] = [
  'default',
  'ask',
  'skip',
  'overwrite',
  'merge_skip',
  'merge_newer',
] as const;

export function resolveEffectiveFileAction(
  policy: QueueConflictPolicy,
  settingsAction: FileExistsSettingAction = 'ask',
): FileExistsSettingAction {
  switch (policy) {
    case 'ask':
      return 'ask';
    case 'skip':
      return 'skip';
    case 'overwrite':
      return 'overwrite';
    case 'merge_skip':
      return 'skip_if_identical';
    case 'merge_newer':
      return 'overwrite_if_newer';
    case 'default':
    default:
      return settingsAction;
  }
}

export function resolveEffectiveFolderDecision(
  policy: QueueConflictPolicy,
  settingsAction: FileExistsSettingAction = 'ask',
): FolderMergeAction | 'ask' {
  switch (policy) {
    case 'ask':
      return 'ask';
    case 'skip':
      return 'skip';
    case 'overwrite':
      return 'merge_overwrite';
    case 'merge_skip':
      return 'merge_skip_identical';
    case 'merge_newer':
      return 'merge_overwrite_newer';
    case 'default':
    default:
      switch (settingsAction) {
        case 'ask':
          return 'ask';
        case 'skip':
          return 'skip';
        case 'skip_if_identical':
        case 'overwrite_if_different':
          return 'merge_skip_identical';
        case 'overwrite_if_newer':
          return 'merge_overwrite_newer';
        case 'overwrite':
        case 'rename':
        case 'resume':
        default:
          return 'merge_overwrite';
      }
  }
}

export function folderMergeActionToBackend(
  action: FolderMergeAction | null | undefined,
  fallbackFileExistsAction: string = '',
): string {
  switch (action) {
    case 'merge_overwrite':
      return 'overwrite';
    case 'merge_skip_identical':
      return 'merge_skip_identical';
    case 'merge_overwrite_newer':
      return 'merge_overwrite_newer';
    case 'skip':
      return 'skip';
    default:
      return fallbackFileExistsAction === 'ask' ? '' : fallbackFileExistsAction;
  }
}
