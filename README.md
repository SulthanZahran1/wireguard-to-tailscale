# wireguard-to-tailscale

Hands-on Go lab repo progressing from raw **WireGuard** (data plane) through the operational walls it deliberately leaves out, into **Tailscale** (control plane, NAT traversal, DERP/MagicSock, and tailnet policy).

Everything runs locally with no root privileges, no TUN devices, and no external network required.

## Watch the explainer

A 90-second film for people who have never configured a network: [labs.zahranm.dev/wireguard](https://labs.zahranm.dev/wireguard/). It covers the seven labs in order, with no voiceover.

## Progression

```
WireGuard (Data Plane)
  ├── 01-cryptokey-routing   AllowedIPs LPM outbound + reverse-path inbound checks
  ├── 02-noise-handshake     X25519 + BLAKE2s + ChaCha20-Poly1305, silent drop, replay, roaming
  └── 03-wireguard-wall      O(N²) mesh configs, IPAM, NAT-to-NAT stalemate
         │
         ▼  What WireGuard deliberately leaves out -> what Tailscale builds on top
         │
Tailscale (Control Plane + Traversal + Policy)
  ├── 04-control-plane       Coordination server, NetMap pushes, Machine/Node/Disco keys
  ├── 05-nat-traversal       EIM vs EDM NATs, STUN, simultaneous hole punching, birthday paradox
  ├── 06-derp-and-magicsock  DERP TCP/443 relay, Disco probes, live upgrade to direct UDP
  └── 07-tailnet-features    Receiver-enforced ACLs, MagicDNS, Subnet Routers, Exit Nodes, Tailnet Lock
```

## Quick Start

```bash
# Launch the interactive 10-slide presentation (http://127.0.0.1:4173)
make present

# Run the full test suite
make test

# Run individual lab traces
make lab-01
make lab-02
make lab-03
make lab-04
make lab-05
make lab-06
make lab-07
```

## How to Use This Repo

Each numbered directory has:
- Core implementation (`*.go`) modeling the real protocol mechanics in minimal, readable Go
- Behavioral & edge-case tests (`*_test.go`)
- A runnable trace program (`cmd/main.go`)

Designed to be used alongside an interactive Socratic tutoring session - read, predict, break, and verify.
