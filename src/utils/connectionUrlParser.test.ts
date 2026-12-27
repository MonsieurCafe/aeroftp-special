// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { applyParsedConnectionUrl, parseConnectionUrl } from './connectionUrlParser';
import type { ConnectionParams } from '../types';

describe('parseConnectionUrl', () => {
    it('parses a standard FTP URL with user, password, host and trailing slash as plain FTP (no encryption)', () => {
        const parsed = parseConnectionUrl('ftp://demo-user:example-pass-123@ftp.example.com/');
        expect(parsed).toEqual({
            protocol: 'ftp',
            server: 'ftp.example.com',
            port: 21,
            portExplicit: false,
            username: 'demo-user',
            password: 'example-pass-123',
            remoteDir: undefined,
            tlsMode: 'none',
        });
    });

    it('detects ftps:// as FTPS implicit TLS on port 990', () => {
        const parsed = parseConnectionUrl('ftps://alice:secret@secure.example.com/');
        expect(parsed).toEqual({
            protocol: 'ftps',
            server: 'secure.example.com',
            port: 990,
            portExplicit: false,
            username: 'alice',
            password: 'secret',
            remoteDir: undefined,
            tlsMode: 'implicit',
        });
    });

    it('detects ftpes:// as FTP explicit TLS on port 21', () => {
        const parsed = parseConnectionUrl('ftpes://alice:secret@secure.example.com:2121/uploads');
        expect(parsed).toEqual({
            protocol: 'ftp',
            server: 'secure.example.com',
            port: 2121,
            portExplicit: true,
            username: 'alice',
            password: 'secret',
            remoteDir: '/uploads',
            tlsMode: 'explicit',
        });
    });

    it('detects sftp:// and scp:// with port 22 and remote path', () => {
        expect(parseConnectionUrl('sftp://deploy:tok123@srv.example.com:2222/var/www/html')).toEqual({
            protocol: 'sftp',
            server: 'srv.example.com',
            port: 2222,
            portExplicit: true,
            username: 'deploy',
            password: 'tok123',
            remoteDir: '/var/www/html',
            tlsMode: undefined,
        });

        expect(parseConnectionUrl('SCP://root:pw@192.168.1.1/etc/config')).toEqual({
            protocol: 'scp',
            server: '192.168.1.1',
            port: 22,
            portExplicit: false,
            username: 'root',
            password: 'pw',
            remoteDir: '/etc/config',
            tlsMode: undefined,
        });
    });

    it('handles special characters (@, :, percent-encoding) in username and password', () => {
        expect(parseConnectionUrl('ftp://user@domain.fr:p@ss:word@ftp.example.fr/')).toEqual({
            protocol: 'ftp',
            server: 'ftp.example.fr',
            port: 21,
            portExplicit: false,
            username: 'user@domain.fr',
            password: 'p@ss:word',
            remoteDir: undefined,
            tlsMode: 'none',
        });

        expect(parseConnectionUrl('ftp://alice%40corp.com:p%40ss%2F1@ftp.example.fr/my%20dir')).toEqual({
            protocol: 'ftp',
            server: 'ftp.example.fr',
            port: 21,
            portExplicit: false,
            username: 'alice@corp.com',
            password: 'p@ss/1',
            remoteDir: '/my dir',
            tlsMode: 'none',
        });

        // Malformed percent sequence in password falls back safely to literal string
        expect(parseConnectionUrl('ftp://bob:100%real@ftp.example.fr')).toMatchObject({
            username: 'bob',
            password: '100%real',
            server: 'ftp.example.fr',
        });
    });

    it('handles username without password and host without credentials', () => {
        expect(parseConnectionUrl('ftp://anonymous@mirror.example.org/pub')).toEqual({
            protocol: 'ftp',
            server: 'mirror.example.org',
            port: 21,
            portExplicit: false,
            username: 'anonymous',
            password: undefined,
            remoteDir: '/pub',
            tlsMode: 'none',
        });

        expect(parseConnectionUrl('  ftp://ftp.example.org:2100  ')).toEqual({
            protocol: 'ftp',
            server: 'ftp.example.org',
            port: 2100,
            portExplicit: true,
            username: undefined,
            password: undefined,
            remoteDir: undefined,
            tlsMode: 'none',
        });
    });

    it('handles bracketed IPv6 hosts', () => {
        expect(parseConnectionUrl('ftp://user:pass@[::1]:2121/data')).toEqual({
            protocol: 'ftp',
            server: '::1',
            port: 2121,
            portExplicit: true,
            username: 'user',
            password: 'pass',
            remoteDir: '/data',
            tlsMode: 'none',
        });
    });

    it('returns null for plain hostnames, unsupported schemes, or invalid ports', () => {
        expect(parseConnectionUrl('ftp.example.com')).toBeNull();
        expect(parseConnectionUrl('https://webdav.example.com/dav')).toBeNull();
        expect(parseConnectionUrl('ftp://')).toBeNull();
        expect(parseConnectionUrl('ftp://user:pass@')).toBeNull();
        expect(parseConnectionUrl('ftp://host:99999/')).toBeNull();
        expect(parseConnectionUrl('ftp://host:abc/')).toBeNull();
    });

    it('parses trailing #port[:tcp|:udp] port knocking sequences (including mixed protocols and :upd typo)', () => {
        expect(parseConnectionUrl('ftp://demo:secret@ftp.example.com/#06646:tcp#44419:upd#12345')).toEqual({
            protocol: 'ftp',
            server: 'ftp.example.com',
            port: 21,
            portExplicit: false,
            username: 'demo',
            password: 'secret',
            remoteDir: undefined,
            tlsMode: 'none',
            portKnockingEnabled: true,
            portKnockingSequence: '06646:tcp 44419:udp 12345',
            portKnockingProtocol: 'tcp',
        });

        expect(parseConnectionUrl('sftp://deploy:pw@ssh.example.com:2222/var/www#06646:udp#44419:udp#12345:udp')).toEqual({
            protocol: 'sftp',
            server: 'ssh.example.com',
            port: 2222,
            portExplicit: true,
            username: 'deploy',
            password: 'pw',
            remoteDir: '/var/www',
            tlsMode: undefined,
            portKnockingEnabled: true,
            portKnockingSequence: '06646 44419 12345',
            portKnockingProtocol: 'udp',
        });

        expect(parseConnectionUrl('ftp://demo:pw@ftp.example.com#06646#44419#12345')).toMatchObject({
            server: 'ftp.example.com',
            portKnockingEnabled: true,
            portKnockingSequence: '06646 44419 12345',
            portKnockingProtocol: 'tcp',
        });

        // Non-port hash fragment does not activate port knocking
        expect(parseConnectionUrl('ftp://demo:pw@ftp.example.com/#section')).toMatchObject({
            server: 'ftp.example.com',
        });
        expect(parseConnectionUrl('ftp://demo:pw@ftp.example.com/#section')?.portKnockingEnabled).toBeUndefined();
    });
});

describe('applyParsedConnectionUrl', () => {
    it('populates host, port, username, password, protocol and plain FTP tlsMode', () => {
        const current: ConnectionParams = {
            server: '',
            port: 21,
            username: '',
            password: '',
            protocol: 'ftp',
            options: { tlsMode: 'explicit' },
        };
        const parsed = parseConnectionUrl('ftp://demo-user:example-pass-123@ftp.example.com/')!;
        const updated = applyParsedConnectionUrl(current, parsed);
        expect(updated).toEqual({
            server: 'ftp.example.com',
            port: 21,
            username: 'demo-user',
            password: 'example-pass-123',
            protocol: 'ftp',
            options: { tlsMode: 'none' },
        });
    });

    it('removes FTP tlsMode when switching to sftp:// and preserves existing password if URL omits it', () => {
        const current: ConnectionParams = {
            server: 'old.host',
            port: 21,
            username: 'old',
            password: 'existing-password',
            protocol: 'ftp',
            options: { tlsMode: 'none', trustPasvAddress: true },
        };
        const parsed = parseConnectionUrl('sftp://newuser@ssh.example.com:2222')!;
        const updated = applyParsedConnectionUrl(current, parsed);
        expect(updated).toEqual({
            server: 'ssh.example.com',
            port: 2222,
            username: 'newuser',
            password: 'existing-password',
            protocol: 'sftp',
            options: { trustPasvAddress: true },
        });
    });

    it('enables and populates port knocking options when present in the pasted URL', () => {
        const current: ConnectionParams = {
            server: '',
            port: 21,
            username: '',
            password: '',
            protocol: 'ftp',
            options: { tlsMode: 'none' },
        };
        const parsed = parseConnectionUrl('ftp://demo:secret@ftp.example.com/#06646:tcp#44419:udp#12345')!;
        const updated = applyParsedConnectionUrl(current, parsed);
        expect(updated).toEqual({
            server: 'ftp.example.com',
            port: 21,
            username: 'demo',
            password: 'secret',
            protocol: 'ftp',
            options: {
                tlsMode: 'none',
                portKnockingEnabled: true,
                portKnockingSequence: '06646:tcp 44419:udp 12345',
                portKnockingProtocol: 'tcp',
            },
        });
    });

    it('auto-accepts self-signed certificates when pasting ftps:// or ftpes:// URLs', () => {
        const base: ConnectionParams = {
            server: '',
            port: 21,
            username: '',
            password: '',
            protocol: 'ftp',
            options: { tlsMode: 'none' },
        };
        const ftps = applyParsedConnectionUrl(base, parseConnectionUrl('ftps://demo:pw@ftp.example.com/')!);
        expect(ftps.protocol).toBe('ftps');
        expect(ftps.options?.tlsMode).toBe('implicit');
        expect(ftps.options?.verifyCert).toBe(false);

        const ftpes = applyParsedConnectionUrl(base, parseConnectionUrl('ftpes://demo:pw@ftp.example.com/')!);
        expect(ftpes.protocol).toBe('ftp');
        expect(ftpes.options?.tlsMode).toBe('explicit');
        expect(ftpes.options?.verifyCert).toBe(false);
    });
});
