// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import { describe, expect, it } from 'vitest';
import {
  QUEUE_CONFLICT_POLICIES,
  folderMergeActionToBackend,
  resolveEffectiveFileAction,
  resolveEffectiveFolderDecision,
} from './queueConflictPolicy';

describe('queueConflictPolicy', () => {
  it('exposes the 6 session conflict policies in dropdown order', () => {
    expect(QUEUE_CONFLICT_POLICIES).toEqual([
      'default',
      'ask',
      'skip',
      'overwrite',
      'merge_skip',
      'merge_newer',
    ]);
  });

  it('resolves file policy from session override or falls back to Settings when default', () => {
    expect(resolveEffectiveFileAction('default', 'ask')).toBe('ask');
    expect(resolveEffectiveFileAction('default', 'skip')).toBe('skip');
    expect(resolveEffectiveFileAction('default', 'overwrite_if_newer')).toBe('overwrite_if_newer');
    expect(resolveEffectiveFileAction('ask', 'overwrite')).toBe('ask');
    expect(resolveEffectiveFileAction('skip', 'ask')).toBe('skip');
    expect(resolveEffectiveFileAction('overwrite', 'skip')).toBe('overwrite');
    expect(resolveEffectiveFileAction('merge_skip', 'ask')).toBe('skip_if_identical');
    expect(resolveEffectiveFileAction('merge_newer', 'ask')).toBe('overwrite_if_newer');
  });

  it('resolves folder decision from session override or maps Settings when default', () => {
    expect(resolveEffectiveFolderDecision('default', 'ask')).toBe('ask');
    expect(resolveEffectiveFolderDecision('default', 'skip')).toBe('skip');
    expect(resolveEffectiveFolderDecision('default', 'overwrite')).toBe('merge_overwrite');
    expect(resolveEffectiveFolderDecision('default', 'skip_if_identical')).toBe('merge_skip_identical');
    expect(resolveEffectiveFolderDecision('default', 'overwrite_if_newer')).toBe('merge_overwrite_newer');
    expect(resolveEffectiveFolderDecision('ask', 'overwrite')).toBe('ask');
    expect(resolveEffectiveFolderDecision('skip', 'ask')).toBe('skip');
    expect(resolveEffectiveFolderDecision('overwrite', 'ask')).toBe('merge_overwrite');
    expect(resolveEffectiveFolderDecision('merge_skip', 'ask')).toBe('merge_skip_identical');
    expect(resolveEffectiveFolderDecision('merge_newer', 'ask')).toBe('merge_overwrite_newer');
  });

  it('maps FolderMergeAction values to Rust backend file_exists_action strings', () => {
    expect(folderMergeActionToBackend('merge_overwrite', 'ask')).toBe('overwrite');
    expect(folderMergeActionToBackend('merge_skip_identical', 'ask')).toBe('merge_skip_identical');
    expect(folderMergeActionToBackend('merge_overwrite_newer', 'ask')).toBe('merge_overwrite_newer');
    expect(folderMergeActionToBackend('skip', 'ask')).toBe('skip');
    expect(folderMergeActionToBackend(null, 'ask')).toBe('');
    expect(folderMergeActionToBackend(null, 'overwrite_if_newer')).toBe('overwrite_if_newer');
  });
});
