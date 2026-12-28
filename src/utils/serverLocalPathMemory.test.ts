// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import { beforeEach, describe, expect, it } from 'vitest';
import {
  SERVER_LOCAL_PATH_STORAGE_KEY,
  formatPortKnockingPorts,
  getRememberedServerLocalPath,
  rememberServerLocalPath,
  serverLocalPathKey,
} from './serverLocalPathMemory';

beforeEach(() => {
  localStorage.clear();
});

describe('serverLocalPathMemory', () => {
  it('keys saved profiles by savedServerId and ad-hoc connections by normalized tuple', () => {
    expect(serverLocalPathKey({ savedServerId: 'srv_42', server: 'ftp.example.com' })).toBe('id:srv_42');
    expect(serverLocalPathKey({ protocol: 'FTPS', server: 'FTP.Example.COM', port: 21, username: 'Alice' }))
      .toBe('conn:ftps|ftp.example.com|21|alice');
    expect(serverLocalPathKey({})).toBeNull();
  });

  it('persists and retrieves last visited local path independently per server', () => {
    const serverA = { savedServerId: 'srv_a' };
    const serverB = { savedServerId: 'srv_b' };

    expect(getRememberedServerLocalPath(serverA)).toBeNull();
    rememberServerLocalPath(serverA, 'D:/Projects/SiteA');
    rememberServerLocalPath(serverB, 'D:/Projects/SiteB');

    expect(getRememberedServerLocalPath(serverA)).toBe('D:/Projects/SiteA');
    expect(getRememberedServerLocalPath(serverB)).toBe('D:/Projects/SiteB');

    // Updating serverA overwrites only serverA
    rememberServerLocalPath(serverA, 'D:/Projects/SiteA/sub');
    expect(getRememberedServerLocalPath(serverA)).toBe('D:/Projects/SiteA/sub');
    expect(getRememberedServerLocalPath(serverB)).toBe('D:/Projects/SiteB');
    expect(localStorage.getItem(SERVER_LOCAL_PATH_STORAGE_KEY)).toContain('D:/Projects/SiteA/sub');
  });

  it('formats port knocking sequences cleanly for the Activity Log', () => {
    expect(formatPortKnockingPorts('11111, 22222:tcp; 33333:udp')).toBe('11111 22222 33333');
    expect(formatPortKnockingPorts('06646 44419 12345')).toBe('6646 44419 12345');
    expect(formatPortKnockingPorts('')).toBe('');
    expect(formatPortKnockingPorts(null)).toBe('');
  });
});
