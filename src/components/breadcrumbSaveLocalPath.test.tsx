// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BreadcrumbBar } from './BreadcrumbBar';

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as Record<string, unknown>).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

describe('BreadcrumbBar save-local-path button', () => {
  it('shows muted state when savedLocalPath is empty and pronounced blue state when saved', async () => {
    const onSave = vi.fn();

    await act(async () => {
      root.render(createElement(BreadcrumbBar, {
        panel: 'local',
        currentPath: 'D:/Projects/Site',
        onNavigate: vi.fn(),
        savedLocalPath: '',
        onSaveLocalPath: onSave,
        t,
      }));
    });

    const btnEmpty = host.querySelector('[data-testid="breadcrumb-save-local-path"]') as HTMLButtonElement | null;
    expect(btnEmpty).not.toBeNull();
    expect(btnEmpty!.getAttribute('data-saved')).toBe('false');
    expect(btnEmpty!.className).toContain('text-gray-400');
    expect(btnEmpty!.className).not.toContain('text-blue-500');

    await act(async () => { btnEmpty!.click(); });
    expect(onSave).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.render(createElement(BreadcrumbBar, {
        panel: 'local',
        currentPath: 'D:/Projects/Site',
        onNavigate: vi.fn(),
        savedLocalPath: 'D:/Projects/Site',
        onSaveLocalPath: onSave,
        t,
      }));
    });

    const btnSaved = host.querySelector('[data-testid="breadcrumb-save-local-path"]') as HTMLButtonElement | null;
    expect(btnSaved!.getAttribute('data-saved')).toBe('true');
    expect(btnSaved!.className).toContain('text-blue-500');
  });

  it('hides the button when onSaveLocalPath is omitted (AeroFile / disconnected mode)', async () => {
    await act(async () => {
      root.render(createElement(BreadcrumbBar, {
        panel: 'local',
        currentPath: 'D:/Projects/Site',
        onNavigate: vi.fn(),
        t,
      }));
    });

    expect(host.querySelector('[data-testid="breadcrumb-save-local-path"]')).toBeNull();
  });
});
