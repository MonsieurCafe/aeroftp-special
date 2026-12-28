// SPDX-License-Identifier: GPL-3.0-or-later

//! Port knocking support for FTP, FTPS, and SFTP connections.
//!
//! Sends a sequence of TCP (SYN) or UDP packets to configured ports on the
//! target host in exact order before opening the real protocol connection.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

const DEFAULT_DELAY_BETWEEN_MS: u64 = 150;
const DEFAULT_DELAY_AFTER_MS: u64 = 300;
const TCP_KNOCK_TIMEOUT_MS: u64 = 250;
const MAX_KNOCK_PORTS: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KnockProtocol {
    Tcp,
    Udp,
}

impl KnockProtocol {
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("udp") => Self::Udp,
            _ => Self::Tcp,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KnockStep {
    pub port: u16,
    pub protocol: KnockProtocol,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PortKnockConfig {
    pub steps: Vec<KnockStep>,
    pub delay_between_ms: u64,
    pub delay_after_ms: u64,
}

impl PortKnockConfig {
    /// Parse a whitespace- or comma-separated port sequence such as
    /// `"06646 44419 12345"` or `"06646:tcp, 44419:udp, 12345"`.
    pub fn parse_sequence(
        sequence: &str,
        default_protocol: KnockProtocol,
    ) -> Result<Vec<KnockStep>, String> {
        let mut steps = Vec::new();
        for token in sequence
            .split(|c: char| c.is_whitespace() || c == ',' || c == ';')
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if steps.len() >= MAX_KNOCK_PORTS {
                return Err(format!(
                    "Port knocking sequence exceeds maximum of {MAX_KNOCK_PORTS} ports"
                ));
            }
            let (port_str, proto) = match token.split_once(':') {
                Some((p, pr)) => {
                    let protocol = match pr.trim().to_ascii_lowercase().as_str() {
                        "tcp" => KnockProtocol::Tcp,
                        "udp" => KnockProtocol::Udp,
                        other => {
                            return Err(format!(
                                "Invalid port knocking protocol '{other}' in token '{token}' (expected tcp or udp)"
                            ));
                        }
                    };
                    (p.trim(), protocol)
                }
                None => (token, default_protocol),
            };
            let port: u16 = port_str.parse().map_err(|_| {
                format!("Invalid port number '{port_str}' in port knocking sequence")
            })?;
            if port == 0 {
                return Err("Port knocking port cannot be 0".to_string());
            }
            steps.push(KnockStep {
                port,
                protocol: proto,
            });
        }
        Ok(steps)
    }

    pub fn from_params(
        enabled: bool,
        sequence: Option<&str>,
        protocol: Option<&str>,
    ) -> Option<Self> {
        if !enabled {
            return None;
        }
        let seq = sequence?.trim();
        if seq.is_empty() {
            return None;
        }
        let default_proto = KnockProtocol::parse(protocol);
        match Self::parse_sequence(seq, default_proto) {
            Ok(steps) if !steps.is_empty() => Some(Self {
                steps,
                delay_between_ms: DEFAULT_DELAY_BETWEEN_MS,
                delay_after_ms: DEFAULT_DELAY_AFTER_MS,
            }),
            Ok(_) => None,
            Err(err) => {
                tracing::warn!("Ignoring invalid port knocking sequence: {err}");
                None
            }
        }
    }

    pub fn from_extra(extra: &HashMap<String, String>) -> Option<Self> {
        let enabled = extra
            .get("port_knocking_enabled")
            .or_else(|| extra.get("portKnockingEnabled"))
            .is_some_and(|v| {
                let s = v.trim();
                s.eq_ignore_ascii_case("true") || s == "1"
            });
        let sequence = extra
            .get("port_knocking_sequence")
            .or_else(|| extra.get("portKnockingSequence"))
            .map(String::as_str);
        let protocol = extra
            .get("port_knocking_protocol")
            .or_else(|| extra.get("portKnockingProtocol"))
            .map(String::as_str);
        Self::from_params(enabled, sequence, protocol)
    }

    /// Extract a bare hostname or IP address from `host`, `host:port`, or `[ipv6]:port`.
    pub fn normalize_host(raw_host: &str) -> &str {
        let trimmed = raw_host.trim();
        if let Some(rest) = trimmed.strip_prefix('[') {
            if let Some((ipv6, _)) = rest.split_once(']') {
                return ipv6;
            }
        }
        // Only strip `:port` when there is a single colon (IPv4 or hostname, not raw IPv6).
        if let Some((host, port)) = trimmed.rsplit_once(':') {
            if !host.contains(':') && !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) {
                return host;
            }
        }
        trimmed
    }

    /// Execute the configured port knocking sequence against `host`.
    pub async fn execute(&self, raw_host: &str) -> Result<(), String> {
        if self.steps.is_empty() {
            return Ok(());
        }

        let host = Self::normalize_host(raw_host);
        if host.is_empty() {
            return Err("Port knocking target host is empty".to_string());
        }

        // Resolve target IP once so every knock packet hits the exact same address.
        let ip: IpAddr = if let Ok(parsed) = host.parse::<IpAddr>() {
            parsed
        } else {
            let lookup_port = self.steps[0].port;
            let mut addrs = tokio::net::lookup_host((host, lookup_port))
                .await
                .map_err(|e| format!("Port knocking DNS lookup failed for '{host}': {e}"))?;
            addrs
                .next()
                .map(|sa| sa.ip())
                .ok_or_else(|| format!("Port knocking DNS lookup returned no IP for '{host}'"))?
        };

        let ports_display = self
            .steps
            .iter()
            .map(|step| step.port.to_string())
            .collect::<Vec<_>>()
            .join(" ");

        tracing::info!(
            "Port knocking {} ({}) across {} port(s): {}",
            host,
            ip,
            self.steps.len(),
            ports_display
        );

        crate::app_events::emit_port_knock_executed(host, &ip.to_string(), &ports_display);

        for (idx, step) in self.steps.iter().enumerate() {
            let target = SocketAddr::new(ip, step.port);
            match step.protocol {
                KnockProtocol::Tcp => {
                    // Sending a TCP SYN is enough for knockd / iptables / nftables;
                    // closed/dropped ports naturally return ConnectionRefused or time out.
                    let _ = tokio::time::timeout(
                        Duration::from_millis(TCP_KNOCK_TIMEOUT_MS),
                        tokio::net::TcpStream::connect(target),
                    )
                    .await;
                }
                KnockProtocol::Udp => {
                    let bind_addr = match ip {
                        IpAddr::V4(_) => SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0),
                        IpAddr::V6(_) => SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), 0),
                    };
                    if let Ok(socket) = tokio::net::UdpSocket::bind(bind_addr).await {
                        let _ = socket.send_to(&[0u8; 1], target).await;
                    }
                }
            }

            if idx + 1 < self.steps.len() && self.delay_between_ms > 0 {
                tokio::time::sleep(Duration::from_millis(self.delay_between_ms)).await;
            }
        }

        if self.delay_after_ms > 0 {
            tokio::time::sleep(Duration::from_millis(self.delay_after_ms)).await;
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_space_and_comma_sequences_with_default_protocol() {
        let tcp = PortKnockConfig::parse_sequence("06646 44419 12345", KnockProtocol::Tcp).unwrap();
        assert_eq!(
            tcp,
            vec![
                KnockStep {
                    port: 6646,
                    protocol: KnockProtocol::Tcp
                },
                KnockStep {
                    port: 44419,
                    protocol: KnockProtocol::Tcp
                },
                KnockStep {
                    port: 12345,
                    protocol: KnockProtocol::Tcp
                },
            ]
        );

        let mixed =
            PortKnockConfig::parse_sequence("06646, 44419:tcp; 12345:UDP", KnockProtocol::Udp)
                .unwrap();
        assert_eq!(
            mixed,
            vec![
                KnockStep {
                    port: 6646,
                    protocol: KnockProtocol::Udp
                },
                KnockStep {
                    port: 44419,
                    protocol: KnockProtocol::Tcp
                },
                KnockStep {
                    port: 12345,
                    protocol: KnockProtocol::Udp
                },
            ]
        );
    }

    #[test]
    fn rejects_invalid_ports_protocols_and_oversized_sequences() {
        assert!(PortKnockConfig::parse_sequence("0", KnockProtocol::Tcp).is_err());
        assert!(PortKnockConfig::parse_sequence("70000", KnockProtocol::Tcp).is_err());
        assert!(PortKnockConfig::parse_sequence("abc", KnockProtocol::Tcp).is_err());
        assert!(PortKnockConfig::parse_sequence("06646:icmp", KnockProtocol::Tcp).is_err());
        let too_many = (1..=20).map(|p| p.to_string()).collect::<Vec<_>>().join(" ");
        assert!(PortKnockConfig::parse_sequence(&too_many, KnockProtocol::Tcp).is_err());
    }

    #[test]
    fn normalizes_hosts_with_optional_ports_and_ipv6() {
        assert_eq!(PortKnockConfig::normalize_host("ftp.example.com"), "ftp.example.com");
        assert_eq!(PortKnockConfig::normalize_host("ftp.example.com:21"), "ftp.example.com");
        assert_eq!(PortKnockConfig::normalize_host("192.168.1.10:2121"), "192.168.1.10");
        assert_eq!(PortKnockConfig::normalize_host("[::1]:21"), "::1");
        assert_eq!(PortKnockConfig::normalize_host("::1"), "::1");
    }

    #[test]
    fn reads_config_from_extra_map() {
        let mut extra = HashMap::new();
        assert!(PortKnockConfig::from_extra(&extra).is_none());

        extra.insert("port_knocking_enabled".into(), "true".into());
        extra.insert("port_knocking_sequence".into(), "06646 44419 12345".into());
        extra.insert("port_knocking_protocol".into(), "udp".into());

        let cfg = PortKnockConfig::from_extra(&extra).expect("enabled config");
        assert_eq!(cfg.steps.len(), 3);
        assert_eq!(cfg.steps[0].protocol, KnockProtocol::Udp);
        assert_eq!(cfg.steps[2].port, 12345);
    }

    #[tokio::test]
    async fn sends_udp_and_tcp_knocks_in_order_on_loopback() {
        let udp = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let udp_port = udp.local_addr().unwrap().port();
        let tcp = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let tcp_port = tcp.local_addr().unwrap().port();

        let cfg = PortKnockConfig {
            steps: vec![
                KnockStep {
                    port: udp_port,
                    protocol: KnockProtocol::Udp,
                },
                KnockStep {
                    port: tcp_port,
                    protocol: KnockProtocol::Tcp,
                },
            ],
            delay_between_ms: 10,
            delay_after_ms: 10,
        };

        cfg.execute("127.0.0.1:21").await.unwrap();

        let mut buf = [0u8; 8];
        let (n, _) = tokio::time::timeout(Duration::from_secs(1), udp.recv_from(&mut buf))
            .await
            .expect("udp knock received")
            .unwrap();
        assert_eq!(n, 1);

        let accepted = tokio::time::timeout(Duration::from_secs(1), tcp.accept())
            .await
            .expect("tcp knock accepted");
        assert!(accepted.is_ok());
    }
}
