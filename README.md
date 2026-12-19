# wireguard-to-tailscale

Hands-on Go lab repo progressing from raw **WireGuard** (data plane) through the operational walls it deliberately leaves out, into **Tailscale** (control plane, NAT traversal, DERP/MagicSock, and tailnet policy).

Everything runs locally with no root privileges, no TUN devices, and no external network required.

## Watch the explainer

A 90-second film for people who have never configured a network: [labs.zahranm.dev/wireguard](https://labs.zahranm.dev/wireguard/). It follows the same plain-English progression as the narrative deck and seven Go labs, with no voiceover.

## Presentation, Deep-Dive & Tutoring

- **Interactive Narrative Deck** ([live at labs.zahranm.dev/wireguard/deck](https://labs.zahranm.dev/wireguard/deck/) · [presentation/index.html](presentation/index.html)): 6-Act story built around everyday analogies (lock & key, sealed envelope, router receptionist, postcards vs phone calls, central phonebook, Birthday Paradox room, blind post office on port 443, door-side bouncer & wax seal), with speaker notes (`N`) and slide grid (`G`).
- **Companion Deep-Dive Guide** ([live deep-dive](https://labs.zahranm.dev/wireguard/deck/deep-dive.html) · [presentation/deep-dive.html](presentation/deep-dive.html)): 8-chapter beginner-friendly walkthrough plus an ELI5 glossary covering CIDR matching, Cryptokey routing, Noise_IK and replay windows, raw `wg0.conf` scaling walls, Control Plane & `NetMap`, STUN/NAT & the Birthday Paradox, DERP/MagicSock, and receiver ACLs + Tailnet Lock.
- **Socratic Tutor Transcript & Resume Handoff** ([docs/socratic-tutor-session.md](docs/socratic-tutor-session.md)): full session log plus a copy-paste handoff prompt to resume tutoring on any device.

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
# Launch the interactive presentation + deep-dive blog (http://127.0.0.1:4173)
make present

# Run presentation linter + full Go test suite
make test

# Run all seven lab traces in order
make all

# Or run individual lab traces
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
