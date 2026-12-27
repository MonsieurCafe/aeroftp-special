// SPDX-License-Identifier: GPL-3.0-or-later

import type { ConnectionParams, FtpTlsMode, ProviderOptions } from '../types';

export type ConnectionUrlProtocol = 'ftp' | 'ftps' | 'sftp' | 'scp';

export interface ParsedConnectionUrl {
    protocol: ConnectionUrlProtocol;
    server: string;
    port: number;
    portExplicit: boolean;
    username?: string;
    password?: string;
    remoteDir?: string;
    tlsMode?: FtpTlsMode;
    portKnockingEnabled?: boolean;
    portKnockingSequence?: string;
    portKnockingProtocol?: 'tcp' | 'udp';
}

const SCHEME_RE = /^(ftp|ftps|ftpes|sftp|scp):\/\/(.*)$/i;
const KNOCK_TOKEN_RE = /^(\d+)(?::(tcp|udp|upd))?$/i;

function parseKnockHash(hash: string): {
    sequence: string;
    protocol: 'tcp' | 'udp';
} | null {
    const tokens = hash
        .split(/[#,\s;]+/)
        .map((t) => t.trim())
        .filter(Boolean);
    if (tokens.length === 0 || tokens.length > 16) return null;

    const entries: Array<{ portText: string; proto?: 'tcp' | 'udp' }> = [];
    for (const token of tokens) {
        const m = KNOCK_TOKEN_RE.exec(token);
        if (!m) return null;
        const portText = m[1];
        const portNum = Number(portText);
        if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
        const rawProto = m[2]?.toLowerCase();
        const proto: 'tcp' | 'udp' | undefined = rawProto === 'udp' || rawProto === 'upd'
            ? 'udp'
            : rawProto === 'tcp'
                ? 'tcp'
                : undefined;
        entries.push({ portText, proto });
    }

    const explicitProtos = new Set(
        entries.map((e) => e.proto).filter((p): p is 'tcp' | 'udp' => !!p),
    );
    const defaultProto: 'tcp' | 'udp' = explicitProtos.size === 1 && explicitProtos.has('udp') ? 'udp' : 'tcp';
    const hasMixedProto = entries.some((e) => e.proto && e.proto !== defaultProto);

    const sequence = entries
        .map((e) => (hasMixedProto && e.proto ? `${e.portText}:${e.proto}` : e.portText))
        .join(' ');

    return { sequence, protocol: defaultProto };
}

function safeDecodeURIComponent(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

function defaultForScheme(scheme: string): {
    protocol: ConnectionUrlProtocol;
    port: number;
    tlsMode?: FtpTlsMode;
} {
    switch (scheme) {
        case 'ftp':
            return { protocol: 'ftp', port: 21, tlsMode: 'none' };
        case 'ftps':
            return { protocol: 'ftps', port: 990, tlsMode: 'implicit' };
        case 'ftpes':
            return { protocol: 'ftp', port: 21, tlsMode: 'explicit' };
        case 'sftp':
            return { protocol: 'sftp', port: 22 };
        case 'scp':
            return { protocol: 'scp', port: 22 };
        default:
            return { protocol: 'ftp', port: 21, tlsMode: 'none' };
    }
}

/**
 * Parse a connection URL pasted into the Server field:
 *   ftp://user:pass@host:port/path
 *   ftps://user:pass@host/
 *   ftpes://user:pass@host/
 *   sftp://user:pass@host:2222/var/www
 *   scp://user:pass@host/tmp
 *
 * Handles unencoded `@` or `:` inside passwords (by splitting authority on the
 * last `@` and userinfo on the first `:`), percent-encoded credentials, and
 * bracketed IPv6 hosts. Returns `null` if the input is not a valid supported URL.
 */
export function parseConnectionUrl(raw: string): ParsedConnectionUrl | null {
    const trimmed = raw.trim();
    const match = SCHEME_RE.exec(trimmed);
    if (!match) return null;

    const scheme = match[1].toLowerCase();
    const rest = match[2];
    if (!rest) return null;

    const slashIdx = rest.indexOf('/');
    const authority = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
    const rawPathWithSuffix = slashIdx === -1 ? '' : rest.slice(slashIdx);

    if (!authority) return null;

    let username: string | undefined;
    let password: string | undefined;
    let hostport: string;

    const lastAt = authority.lastIndexOf('@');
    if (lastAt !== -1) {
        const userinfo = authority.slice(0, lastAt);
        hostport = authority.slice(lastAt + 1);
        const firstColon = userinfo.indexOf(':');
        if (firstColon === -1) {
            username = safeDecodeURIComponent(userinfo);
        } else {
            username = safeDecodeURIComponent(userinfo.slice(0, firstColon));
            password = safeDecodeURIComponent(userinfo.slice(firstColon + 1));
        }
    } else {
        hostport = authority;
    }

    // Strip any query/hash accidentally attached directly to host when there is no `/`
    let hashFragment = '';
    const suffixIdx = hostport.search(/[?#]/);
    if (suffixIdx !== -1) {
        const hostSuffix = hostport.slice(suffixIdx);
        const hashPos = hostSuffix.indexOf('#');
        if (hashPos !== -1) {
            hashFragment = hostSuffix.slice(hashPos + 1);
        }
        hostport = hostport.slice(0, suffixIdx);
    }

    const defaults = defaultForScheme(scheme);
    let server = '';
    let port = defaults.port;
    let portExplicit = false;

    if (hostport.startsWith('[')) {
        const closeBracket = hostport.indexOf(']');
        if (closeBracket === -1) return null;
        server = hostport.slice(1, closeBracket).trim();
        const afterBracket = hostport.slice(closeBracket + 1);
        if (afterBracket) {
            if (!afterBracket.startsWith(':')) return null;
            const portStr = afterBracket.slice(1);
            if (!/^\d+$/.test(portStr)) return null;
            const parsedPort = Number(portStr);
            if (parsedPort < 1 || parsedPort > 65535) return null;
            port = parsedPort;
            portExplicit = true;
        }
    } else {
        const lastColon = hostport.lastIndexOf(':');
        if (lastColon !== -1) {
            const portStr = hostport.slice(lastColon + 1);
            if (!/^\d+$/.test(portStr)) return null;
            const parsedPort = Number(portStr);
            if (parsedPort < 1 || parsedPort > 65535) return null;
            server = hostport.slice(0, lastColon).trim();
            port = parsedPort;
            portExplicit = true;
        } else {
            server = hostport.trim();
        }
    }

    if (!server || /\s/.test(server)) return null;

    let remoteDir: string | undefined;
    if (rawPathWithSuffix) {
        const hashPos = rawPathWithSuffix.indexOf('#');
        if (hashPos !== -1) {
            hashFragment = rawPathWithSuffix.slice(hashPos + 1);
        }
        const pathEnd = rawPathWithSuffix.search(/[?#]/);
        const rawPath = pathEnd === -1 ? rawPathWithSuffix : rawPathWithSuffix.slice(0, pathEnd);
        const decodedPath = safeDecodeURIComponent(rawPath);
        if (decodedPath && decodedPath !== '/') {
            remoteDir = decodedPath;
        }
    }

    const knock = hashFragment ? parseKnockHash(hashFragment) : null;

    return {
        protocol: defaults.protocol,
        server,
        port,
        portExplicit,
        username,
        password,
        remoteDir,
        tlsMode: defaults.tlsMode,
        ...(knock ? {
            portKnockingEnabled: true,
            portKnockingSequence: knock.sequence,
            portKnockingProtocol: knock.protocol,
        } : {}),
    };
}

/**
 * Merge a parsed connection URL into existing ConnectionParams.
 */
export function applyParsedConnectionUrl(
    current: ConnectionParams,
    parsed: ParsedConnectionUrl,
): ConnectionParams {
    const nextOptions: ProviderOptions = { ...(current.options || {}) };

    if (parsed.protocol === 'ftp' || parsed.protocol === 'ftps') {
        if (parsed.tlsMode) {
            nextOptions.tlsMode = parsed.tlsMode;
        }
        const usesTls = parsed.protocol === 'ftps' || (parsed.tlsMode !== undefined && parsed.tlsMode !== 'none');
        if (usesTls && nextOptions.verifyCert === undefined) {
            nextOptions.verifyCert = false;
        }
    } else {
        delete nextOptions.tlsMode;
        delete nextOptions.ftpsMode;
    }

    if (parsed.portKnockingEnabled && parsed.portKnockingSequence) {
        nextOptions.portKnockingEnabled = true;
        nextOptions.portKnockingSequence = parsed.portKnockingSequence;
        nextOptions.portKnockingProtocol = parsed.portKnockingProtocol || 'tcp';
    }

    return {
        ...current,
        protocol: parsed.protocol,
        server: parsed.server,
        port: parsed.port,
        username: parsed.username !== undefined ? parsed.username : current.username,
        password: parsed.password !== undefined ? parsed.password : current.password,
        options: nextOptions,
    };
}
