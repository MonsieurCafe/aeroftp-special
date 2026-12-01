// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KOCKA_SHIPPED_ICONS } from './IconPickerDialog';
import { isImageAvatar } from './UserAvatar';

describe('Kocka shipped provider icons', () => {
    it('ships all 5 Kocka color variants with expected names and existing PNG files', () => {
        expect(KOCKA_SHIPPED_ICONS.map((icon) => icon.name)).toEqual([
            'Kocka Bleu',
            'Kocka Magenta',
            'Kocka Orange',
            'Kocka Rouge',
            'Kocka Vert',
        ]);

        for (const icon of KOCKA_SHIPPED_ICONS) {
            expect(isImageAvatar(icon.src)).toBe(true);
            expect(existsSync(`public${icon.src}`), `missing asset public${icon.src}`).toBe(true);
        }
    });
});
