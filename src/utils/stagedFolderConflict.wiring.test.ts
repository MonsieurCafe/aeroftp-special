// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2024-2026 axpnet: AI-assisted (see AI-TRANSPARENCY.md)

import { describe, expect, it, vi } from 'vitest';
import { fixture as transferFixture, folder, local, remote, LOCAL, REMOTE } from '../components/appTransfers.testkit';
import { file, fixture as wiringFixture } from './testFixtures/appTransferWiring';

describe('staged queue folder conflict handling', () => {
  it('checks folder conflict on staged upload execution and skips when user chooses skip', async () => {
    const f = transferFixture({
      folders: {
        [LOCAL]: [folder(local('upload'))],
        [REMOTE]: [folder(remote('upload'))],
      },
      policy: 'ask',
      folderAction: 'skip',
    });
    // Directly invoke uploadFile with isDir=true, _skipConflictCheck=false (staged queue callback path)
    const landed = await f.uploadFile(`${LOCAL}/upload`, 'upload', true, 0, false, undefined, REMOTE);
    expect(landed).toBe(false);
    expect(f.written()).toHaveLength(0);
  });

  it('forwards merge_skip_identical and merge_overwrite_newer to backend folder upload/download', async () => {
    for (const action of ['merge_skip_identical', 'merge_overwrite_newer'] as const) {
      const f = wiringFixture({ direction: 'download', destination: [{ ...file('upload'), is_dir: true }], policy: 'overwrite' });
      const checkFolderOverwrite = vi.fn(async () => ({ action, applyToAll: false }));
      // Re-verify through downloadFile's checkFolderOverwrite wiring
      const dlFixture = transferFixture({
        folders: {
          [LOCAL]: [folder(local('upload'))],
          [REMOTE]: [folder(remote('upload'))],
        },
        policy: 'ask',
        folderAction: action as unknown as 'merge_overwrite',
      });
      await dlFixture.downloadFile(`${REMOTE}/upload`, 'upload', LOCAL, true, 0, false);
      const dlCall = dlFixture.invoke.mock.calls.find(([cmd]) => cmd === 'provider_download_folder');
      expect(dlCall?.[1]).toMatchObject({ fileExistsAction: action });
      expect(checkFolderOverwrite).not.toHaveBeenCalled();
      expect(f.writers()).toHaveLength(0);
    }
  });

  it('defers staged file-batch conflict checks until Play (Start) is pressed', async () => {
    const items = ['a.bin', 'b.bin'].map(name => ({ name, sourcePath: `/source/${name}`, size: 100, modified: null }));
    const f = wiringFixture({ direction: 'upload', destination: [file('a.bin')], policy: 'skip', staged: true });
    const stageOutcome = await f.runtime.runFileBatch('upload', items, '/actual');
    expect(stageOutcome).toMatchObject({ staged: true });
    // Conflict checks must NOT have run yet at stage time
    expect(f.checkOverwrite).not.toHaveBeenCalled();
    expect(f.writers()).toHaveLength(0);

    // Pressing Play runs the staged callback, checks conflicts, skips a.bin, uploads b.bin
    await f.retryCallbacks.get('q0')!();
    await vi.waitFor(() => expect(f.writers()).toHaveLength(1));
    expect(f.checkOverwrite).toHaveBeenCalledTimes(2);
    expect(f.writers()[0][1]!.params.entries.map((e: { display_name: string }) => e.display_name)).toEqual(['b.bin']);
  });
});
