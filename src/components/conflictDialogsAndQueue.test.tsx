// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverwriteDialog } from './OverwriteDialog';
import { FolderOverwriteDialog } from './FolderOverwriteDialog';
import { TransferQueue, type TransferItem } from './TransferQueue';
import { I18nProvider } from '../i18n';
import type { QueueConflictPolicy } from '../utils/queueConflictPolicy';

const withI18n = (node: React.ReactElement) => createElement(I18nProvider, null, node);

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('OverwriteDialog Always overwrite / Always skip buttons', () => {
  it('renders Always overwrite and Always skip even when queueCount is 0 and forwards applyToAll=true', async () => {
    const onDecision = vi.fn();
    await act(async () => {
      root.render(withI18n(createElement(OverwriteDialog, {
        isOpen: true,
        source: { name: 'a.php', size: 100, isRemote: false },
        destination: { name: 'a.php', size: 200, isRemote: true },
        queueCount: 0,
        onDecision,
        onCancel: vi.fn(),
      })));
    });

    const alwaysOverwrite = host.querySelector('[data-testid="overwrite-always-confirm"]') as HTMLButtonElement | null;
    const alwaysSkip = host.querySelector('[data-testid="overwrite-always-skip"]') as HTMLButtonElement | null;
    expect(alwaysOverwrite).not.toBeNull();
    expect(alwaysSkip).not.toBeNull();

    await act(async () => { alwaysOverwrite!.click(); });
    expect(onDecision).toHaveBeenLastCalledWith('overwrite', true);

    await act(async () => { alwaysSkip!.click(); });
    expect(onDecision).toHaveBeenLastCalledWith('skip', true);
  });
});

describe('FolderOverwriteDialog apply-to-all folders checkbox', () => {
  it('always displays the checkbox even when queueCount is 0 and passes applyToAll=true when checked', async () => {
    const onDecision = vi.fn();
    await act(async () => {
      root.render(withI18n(createElement(FolderOverwriteDialog, {
        isOpen: true,
        folderName: 'upload',
        direction: 'upload',
        queueCount: 0,
        onDecision,
        onCancel: vi.fn(),
      })));
    });

    const checkboxContainer = host.querySelector('[data-testid="folder-overwrite-apply-all"]');
    expect(checkboxContainer).not.toBeNull();
    const checkbox = checkboxContainer!.querySelector('[role="checkbox"]') as HTMLElement | null;
    expect(checkbox).not.toBeNull();

    await act(async () => { checkbox!.click(); });

    const mergeSkipBtn = Array.from(host.querySelectorAll('button')).find(btn =>
      btn.textContent?.toLowerCase().includes('skip identical') || btn.textContent?.toLowerCase().includes('identiques')
    );
    expect(mergeSkipBtn).toBeDefined();
    await act(async () => { mergeSkipBtn!.click(); });
    expect(onDecision).toHaveBeenCalledWith('merge_skip_identical', true);
  });
});

describe('TransferQueue conflict policy dropdown', () => {
  const stagedItem: TransferItem = {
    id: 't1',
    filename: 'upload',
    path: '/local/upload',
    size: 0,
    status: 'staged',
    type: 'upload',
    isFolder: true,
  };

  it('opens 6 conflict choices, shows the active session selection, and invokes onConflictPolicyChange', async () => {
    const onPolicyChange = vi.fn();
    const renderQueue = async (policy: QueueConflictPolicy) => {
      await act(async () => {
        root.render(withI18n(createElement(TransferQueue, {
          items: [stagedItem],
          isVisible: true,
          onToggle: vi.fn(),
          canRetryItem: () => false,
          onStartAll: vi.fn(),
          conflictPolicy: policy,
          onConflictPolicyChange: onPolicyChange,
        })));
      });
    };

    await renderQueue('default');
    const trigger = host.querySelector('[data-testid="queue-conflict-policy-button"]') as HTMLButtonElement | null;
    expect(trigger).not.toBeNull();

    await act(async () => { trigger!.click(); });
    const menu = host.querySelector('[data-testid="queue-conflict-policy-menu"]');
    expect(menu).not.toBeNull();

    const options = menu!.querySelectorAll('[role="menuitemradio"]');
    expect(options).toHaveLength(6);
    expect(menu!.querySelector('[data-testid="queue-conflict-policy-option-default"]')?.getAttribute('aria-checked')).toBe('true');

    const mergeNewer = menu!.querySelector('[data-testid="queue-conflict-policy-option-merge_newer"]') as HTMLButtonElement;
    await act(async () => { mergeNewer.click(); });
    expect(onPolicyChange).toHaveBeenCalledWith('merge_newer');

    // Re-render with updated session policy and verify it is marked selected when re-opened
    await renderQueue('merge_newer');
    await act(async () => { trigger!.click(); });
    expect(host.querySelector('[data-testid="queue-conflict-policy-option-merge_newer"]')?.getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[data-testid="queue-conflict-policy-option-default"]')?.getAttribute('aria-checked')).toBe('false');
  });
});
