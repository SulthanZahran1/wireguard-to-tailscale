(() => {
  "use strict";

  const shell = document.getElementById("deckShell");
  const slides = Array.from(document.querySelectorAll(".slide"));
  const counterEl = document.getElementById("slideCounter");
  const sectionTrack = document.getElementById("sectionTrack");
  const progressFill = document.getElementById("progressFill");
  const notesDrawer = document.getElementById("notesDrawer");
  const notesBody = document.getElementById("notesBody");
  const btnNotes = document.getElementById("btnNotes");
  const overviewModal = document.getElementById("overviewModal");
  const overviewGrid = document.getElementById("overviewGrid");

  const speakerNotes = [
    {
      points: [
        "Core thesis: How a 4,000-line encrypted tunnel becomes a zero-config peer-to-peer mesh — without putting a central VPN bottleneck in the middle of your traffic.",
        "Traditional VPNs force every packet through a central VPS gateway (latency, bottleneck, single point of failure).",
        "Click the topology toggle live: WireGuard gives fast direct encrypted tunnels, and Tailscale adds the control plane + NAT traversal so you never configure tunnels by hand."
      ],
      qa: "Audience question to expect: 'Wait, isn't Tailscale still centralized?' Answer: Control plane is centralized, data plane is peer-to-peer. We prove how on Slide 6."
    },
    {
      points: [
        "Everything in WireGuard and Tailscale builds on three simple building blocks — no prior networking background needed.",
        "CIDR /N freezes the first N of 32 bits: /32 is 1 machine, /16 is 65,536, /0 is the whole internet. Click 10.20.1.5 vs 10.20.9.9 to show Longest Prefix Match.",
        "Encapsulation: your private overlay packet (10.0.0.1 -> 10.0.0.2) is encrypted inside a public UDP envelope so ISPs can route it without reading it.",
        "NAT sticky notes: your home router collapses many LAN devices onto one public IP using ports — and drops any unsolicited inbound packet."
      ],
      qa: "Key takeaway to emphasize: ports are how one public IP serves an entire home LAN, and routers drop unsolicited inbound packets."
    },
    {
      points: [
        "WireGuard binds each peer's public key to a list of AllowedIPs. That single table runs in both directions.",
        "Outbound: find the longest-prefix match for the packet's destination IP, then encrypt to that peer's public key.",
        "Inbound: after decrypting with Peer X's key, look up the inner source IP — LPM must resolve back to Peer X. Run the Mallory spoof live: even though 10.0.0.2 sits inside Mallory's /24, Alice's /32 wins so WireGuard drops it."
      ],
      qa: "Point out the practical consequence: a compromised branch gateway cannot spoof packets pretending to be your laptop."
    },
    {
      points: [
        "WireGuard uses a fixed cryptographic suite (X25519 key agreement, ChaCha20-Poly1305 encryption, BLAKE2s hashing) inside the 1-RTT Noise_IK handshake.",
        "Walk through steps 1 to 5 live. Unknown peer, bad tag, or replayed timestamp produces zero bytes back — invisible to port scanners.",
        "Show step 4 (Wi-Fi -> 5G roaming) and step 5 (forged hijack) back to back: roaming only updates the endpoint after AEAD verification passes."
      ],
      qa: "Why no cipher negotiation? Fixed modern primitives eliminate downgrade attacks and keep the kernel implementation tiny (~4,000 lines)."
    },
    {
      points: [
        "WireGuard gives you a rock-solid encrypted pipe — and stops there on purpose. Scaling raw WireGuard across real teams hits four immediate walls.",
        "Drag the fleet slider up to 40+ nodes: an N-node mesh needs N*(N-1) peer entries, so adding one laptop means editing every other machine.",
        "No built-in IPAM or key revocation, two NAT-ed devices stall in deadlock, and WireGuard only knows public keys — never users, roles, or port-level ACLs."
      ],
      qa: "Emphasize that WireGuard is not broken — it deliberately leaves coordination and NAT traversal to a higher layer."
    },
    {
      points: [
        "Tailscale solves the WireGuard wall by splitting the system in two: a central Coordination Server pushes NetMap updates, while your packets still travel directly over WireGuard.",
        "Three distinct keys: MachineKey (long-lived device identity with Coord), NodeKey (rotatable WireGuard key), and DiscoKey (path discovery probes).",
        "Click Add Node and Rotate Bob's NodeKey live: automatic 100.64.0.0/10 IPAM, O(1) operator updates, and private keys never leave the device."
      ],
      qa: "Coord sees who may talk — never what they say."
    },
    {
      points: [
        "Two laptops behind NATs face a deadlock: neither router accepts unsolicited inbound packets. Tailscale breaks it by exploiting how NATs allocate ports.",
        "Easy NAT (EIM) always maps your socket to the same external port regardless of destination, so STUN + simultaneous UDP hole punching works in 2 packets.",
        "Hard NAT (EDM) assigns a fresh external port per destination, breaking naive 1-to-1 STUN. Click Birthday Paradox Spray: Easy sprays ~512 pinholes while Hard opens ~512 sockets toward Easy's known port — over 64,511 ports, collision exceeds 98%."
      ],
      qa: "Birthday paradox math: 1 - (1 - 512/64511)^512 is ~98.3%."
    },
    {
      points: [
        "Waiting for NAT traversal before sending packet #1 feels slow and fragile. Tailscale flips the order with DERP and MagicSock.",
        "DERP (HTTPS/TCP 443) relays already-encrypted WireGuard frames addressed by destination NodeKey. Firewalls rarely block 443, and DERP sees only ciphertext.",
        "Click 1 (DERP immediate), 2 (Disco CallMeMaybe + UDP Ping/Pong upgrades live to Direct UDP), and 3 (NAT reboots -> instant fallback to DERP) without dropping the tunnel."
      ],
      qa: "Can DERP read your packets? Never — the payload is already WireGuard-encrypted end-to-end."
    },
    {
      points: [
        "Once every node receives an authenticated NetMap and speaks WireGuard, four major capabilities drop out with almost no extra infrastructure.",
        "Receiver-enforced ACLs compile into per-node PacketFilter rules evaluated at the destination after decryption. MagicDNS resolves short names locally via 100.100.100.100.",
        "Subnet Routers (192.168.10.0/24) and Exit Nodes (0.0.0.0/0) are just peers advertising prefixes in AllowedIPs. End on Tailnet Lock: Ed25519 signing stops even a compromised Coord Server from injecting a rogue peer."
      ],
      qa: "Why receiver-enforced ACLs? No central firewall hairpin, and the receiver already cryptographically verified the sender's WireGuard key."
    },
    {
      points: [
        "Every layer solves one concrete job and delegates the rest. Click any layer to inspect what it owns, what breaks without it, and how to run its Go lab locally.",
        "Point engineers in the room to `make test` and `make lab-01` .. `make lab-07` in this repo to run every protocol mechanic in Go."
      ],
      qa: "Great closing line: WireGuard is the engine; Tailscale is the transmission, steering, and GPS."
    }
  ];

  let current = 0;

  function renderNotes() {
    const note = speakerNotes[current];
    if (!note) return;
    notesBody.innerHTML = `
      <div class="lab-sub">Slide ${current + 1}: ${slides[current].dataset.title}</div>
      <ul class="point-list">
        ${note.points.map((p) => `<li><span>${p}</span></li>`).join("")}
      </ul>
      <div class="notes-qa"><strong>Q&amp;A Cue:</strong> ${note.qa}</div>
    `;
  }

  function renderOverview() {
    overviewGrid.innerHTML = slides
      .map(
        (s, idx) => `
        <button class="overview-card ${idx === current ? "is-current" : ""}" type="button" data-jump="${idx}">
          <span class="overview-card-num">Slide ${idx + 1} · ${s.dataset.section}</span>
          <span class="overview-card-title">${s.dataset.title}</span>
          <span class="overview-card-sub">${s.dataset.sub}</span>
        </button>`
      )
      .join("");
    overviewGrid.querySelectorAll("[data-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        goTo(Number(btn.dataset.jump));
        overviewModal.classList.remove("is-open");
      });
    });
  }

  function goTo(index) {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    slides.forEach((s, i) => s.classList.toggle("is-active", i === clamped));
    current = clamped;
    const active = slides[current];
    shell.dataset.theme = active.dataset.theme || "light";
    sectionTrack.textContent = active.dataset.section || "";
    counterEl.textContent = `${current + 1} / ${slides.length}`;
    progressFill.style.width = `${((current + 1) / slides.length) * 100}%`;
    document.getElementById("btnPrev").disabled = current === 0;
    document.getElementById("btnNext").textContent = current === slides.length - 1 ? "Restart" : "Next";
    history.replaceState(null, "", `#slide-${current + 1}`);
    renderNotes();
    renderOverview();
  }

  document.getElementById("btnPrev").addEventListener("click", () => goTo(current - 1));
  document.getElementById("btnNext").addEventListener("click", () => {
    if (current === slides.length - 1) goTo(0);
    else goTo(current + 1);
  });

  document.querySelectorAll("[data-goto]").forEach((el) => {
    el.addEventListener("click", () => goTo(Number(el.dataset.goto)));
  });

  function toggleNotes(force) {
    const open = typeof force === "boolean" ? force : !notesDrawer.classList.contains("is-open");
    notesDrawer.classList.toggle("is-open", open);
    btnNotes.setAttribute("aria-pressed", String(open));
  }

  btnNotes.addEventListener("click", () => toggleNotes());
  document.getElementById("btnCloseNotes").addEventListener("click", () => toggleNotes(false));

  function toggleOverview(force) {
    const open = typeof force === "boolean" ? force : !overviewModal.classList.contains("is-open");
    overviewModal.classList.toggle("is-open", open);
  }

  document.getElementById("btnOverview").addEventListener("click", () => toggleOverview());
  document.getElementById("btnSummaryGrid").addEventListener("click", () => toggleOverview(true));
  document.getElementById("btnCloseOverview").addEventListener("click", () => toggleOverview(false));

  document.getElementById("btnFull").addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  document.addEventListener("keydown", (e) => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault();
      if (current < slides.length - 1) goTo(current + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      goTo(current - 1);
    } else if (e.key === "Home") {
      goTo(0);
    } else if (e.key === "End") {
      goTo(slides.length - 1);
    } else if (e.key.toLowerCase() === "n") {
      toggleNotes();
    } else if (e.key.toLowerCase() === "g") {
      toggleOverview();
    } else if (e.key.toLowerCase() === "f") {
      document.getElementById("btnFull").click();
    } else if (e.key === "Escape") {
      toggleOverview(false);
      toggleNotes(false);
    }
  });

  // =========================================================================
  // SLIDE 1: HERO TOPOLOGY TOGGLE
  // =========================================================================
  let heroMode = "mesh";
  function setHeroMode(mode) {
    heroMode = mode;
    const isMesh = mode === "mesh";
    document.getElementById("heroMeshGroup").style.display = isMesh ? "" : "none";
    document.getElementById("heroHubGroup").style.display = isMesh ? "none" : "";
    document.getElementById("heroTopoTitle").textContent = isMesh
      ? "Peer-to-Peer Mesh"
      : "Traditional Hub VPN";
    document.getElementById("heroKpiPath").textContent = isMesh ? "Direct" : "Hairpin";
    document.getElementById("heroKpiBottle").textContent = isMesh ? "None" : "1 VPS";
    document.getElementById("heroKpiBlind").textContent = isMesh ? "Never" : "Decrypted";
    document.querySelectorAll("[data-hero-mode]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.heroMode === mode);
    });
  }
  document.querySelectorAll("[data-hero-mode]").forEach((b) => {
    b.addEventListener("click", () => setHeroMode(b.dataset.heroMode));
  });
  document.getElementById("heroModeToggle").addEventListener("click", () => {
    setHeroMode(heroMode === "mesh" ? "hub" : "mesh");
  });

  // =========================================================================
  // SLIDE 2: CIDR + NAT LAB
  // =========================================================================
  function parseIPv4(str) {
    const parts = str.trim().split(".");
    if (parts.length !== 4) return null;
    let out = 0;
    for (const p of parts) {
      if (!/^\d+$/.test(p)) return null;
      const n = Number(p);
      if (n < 0 || n > 255) return null;
      out = ((out << 8) | n) >>> 0;
    }
    return out;
  }

  function matchPrefix(ipInt, baseInt, bits) {
    if (bits === 0) return true;
    const mask = (0xffffffff << (32 - bits)) >>> 0;
    return ((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0);
  }

  const cidrRules = [
    { prefix: "10.20.1.5/32", base: "10.20.1.5", bits: 32, count: "1", owner: "alice-laptop" },
    { prefix: "10.20.0.0/16", base: "10.20.0.0", bits: 16, count: "65,536", owner: "office-gw" },
    { prefix: "0.0.0.0/0", base: "0.0.0.0", bits: 0, count: "4,294,967,296", owner: "exit-node" }
  ];

  const cidrInput = document.getElementById("cidrInput");
  const cidrTbody = document.querySelector("#cidrTable tbody");
  const cidrStatus = document.getElementById("cidrStatus");

  function evalCidr() {
    const ipInt = parseIPv4(cidrInput.value);
    if (ipInt === null) {
      cidrStatus.className = "status-banner is-bad";
      cidrStatus.textContent = "Enter a valid IPv4 address like 10.20.1.5.";
      return;
    }
    let best = null;
    const rows = cidrRules.map((r) => {
      const ok = matchPrefix(ipInt, parseIPv4(r.base), r.bits);
      if (ok && (!best || r.bits > best.bits)) best = r;
      return { ...r, ok };
    });
    cidrTbody.innerHTML = rows
      .map((r) => {
        const isWinner = best && best.prefix === r.prefix;
        return `<tr class="${isWinner ? "is-match" : ""}">
          <td><code>${r.prefix}</code></td>
          <td>${r.bits} / 32</td>
          <td>${r.count}</td>
          <td>${isWinner ? `Winner (${r.owner})` : r.ok ? "Matches (less specific)" : "No match"}</td>
        </tr>`;
      })
      .join("");
    cidrStatus.className = "status-banner is-ok";
    cidrStatus.innerHTML = `<strong>Longest Prefix Match:</strong> <code>${cidrInput.value.trim()}</code> routes to <strong>${best.owner}</strong> via <code>${best.prefix}</code> (${best.bits} frozen bits).`;
  }
  cidrInput.addEventListener("input", evalCidr);
  document.querySelectorAll("[data-cidr-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      cidrInput.value = b.dataset.cidrPreset;
      evalCidr();
    });
  });
  evalCidr();

  document.querySelectorAll("[data-prim-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.primTab;
      document.querySelectorAll("[data-prim-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
      document.getElementById("primTabCidr").style.display = tab === "cidr" ? "grid" : "none";
      document.getElementById("primTabNat").style.display = tab === "nat" ? "grid" : "none";
    });
  });

  let natPinholeReady = false;
  const natOuterFlow = document.getElementById("natOuterFlow");
  const natInnerFlow = document.getElementById("natInnerFlow");
  const natTableLog = document.getElementById("natTableLog");
  const natSimStatus = document.getElementById("natSimStatus");

  document.getElementById("btnNatSend").addEventListener("click", () => {
    natPinholeReady = true;
    natOuterFlow.textContent = "198.51.100.42:49152 → 203.0.113.5:51820";
    natInnerFlow.textContent = '10.0.0.1 → 10.0.0.2 ("GET /health")';
    natTableLog.textContent =
      "Router NAT Table:\n  ext 198.51.100.42:49152  <-->  remote 203.0.113.5:51820  ==>  LAN 192.168.1.10:51820";
    natSimStatus.className = "status-banner is-ok";
    natSimStatus.textContent = "Outbound sent! Router rewrote 192.168.1.10 -> 198.51.100.42:49152 and created a sticky note expecting replies from 203.0.113.5:51820.";
  });

  document.getElementById("btnNatReply").addEventListener("click", () => {
    if (!natPinholeReady) {
      natSimStatus.className = "status-banner is-warn";
      natSimStatus.textContent = "No sticky note exists yet — send an outbound packet in step 1 first.";
      return;
    }
    natOuterFlow.textContent = "203.0.113.5:51820 → 198.51.100.42:49152";
    natInnerFlow.textContent = '10.0.0.2 → 10.0.0.1 ("200 OK")';
    natSimStatus.className = "status-banner is-ok";
    natSimStatus.textContent = "DELIVERED: Remote address matches the sticky note, so NAT rewrites destination back to 192.168.1.10:51820.";
  });

  document.getElementById("btnNatStranger").addEventListener("click", () => {
    natOuterFlow.textContent = "198.51.100.99:40000 → 198.51.100.42:49152";
    natInnerFlow.textContent = "(unsolicited inbound UDP)";
    natSimStatus.className = "status-banner is-bad";
    natSimStatus.textContent = "DROPPED AT ROUTER: 198.51.100.99:40000 has no matching sticky note in the NAT table, so the firewall discards it immediately.";
  });

  // =========================================================================
  // SLIDE 3: CRYPTOKEY ROUTING
  // =========================================================================
  const ckPeers = [
    { id: "alice", name: "alice", prefix: "10.0.0.2/32", base: "10.0.0.2", bits: 32 },
    { id: "mallory", name: "mallory", prefix: "10.0.0.0/24", base: "10.0.0.0", bits: 24 },
    { id: "exit", name: "exit-node", prefix: "0.0.0.0/0", base: "0.0.0.0", bits: 0 }
  ];

  function ckLpm(ipStr) {
    const ipInt = parseIPv4(ipStr);
    let best = null;
    for (const p of ckPeers) {
      if (matchPrefix(ipInt, parseIPv4(p.base), p.bits)) {
        if (!best || p.bits > best.bits) best = p;
      }
    }
    return best;
  }

  const ckResult = document.getElementById("ckResult");
  function highlightCkRow(peerId, cls) {
    document.querySelectorAll("#ckPeerRows tr").forEach((tr) => {
      tr.classList.remove("is-ok", "is-bad", "is-match");
      if (tr.dataset.peer === peerId) tr.classList.add(cls);
    });
  }

  function evalCkInbound() {
    const auth = document.getElementById("ckAuthPeer").value;
    const src = document.getElementById("ckSrcIp").value;
    const owner = ckLpm(src);
    if (owner.id === auth) {
      highlightCkRow(owner.id, "is-ok");
      ckResult.className = "status-banner is-ok";
      ckResult.innerHTML = `<strong>ACCEPT:</strong> Packet decrypted as <code>${auth}</code>, and LPM for <code>${src}</code> resolves to <code>${owner.name}</code> (<code>${owner.prefix}</code>).`;
    } else {
      highlightCkRow(owner.id, "is-bad");
      ckResult.className = "status-banner is-bad";
      ckResult.innerHTML = `<strong>DROP (Spoof Blocked):</strong> Decrypted as <code>${auth}</code>, but LPM for <code>${src}</code> belongs to <strong>${owner.name}</strong> (<code>${owner.prefix}</code>), not <code>${auth}</code>.`;
    }
  }

  function evalCkOutbound() {
    const dst = document.getElementById("ckDstIp").value;
    const owner = ckLpm(dst);
    highlightCkRow(owner.id, "is-match");
    ckResult.className = "status-banner is-ok";
    ckResult.innerHTML = `<strong>ENCRYPT &amp; SEND:</strong> Outbound destination <code>${dst}</code> matched <code>${owner.prefix}</code> -> encrypted with <strong>${owner.name}</strong>'s public key.`;
  }

  document.querySelectorAll("[data-ck-dir]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dir = btn.dataset.ckDir;
      document.querySelectorAll("[data-ck-dir]").forEach((b) => b.classList.toggle("is-active", b === btn));
      document.getElementById("ckInboundControls").style.display = dir === "inbound" ? "flex" : "none";
      document.getElementById("ckOutboundControls").style.display = dir === "outbound" ? "flex" : "none";
      document.getElementById("ckCodeRule").textContent =
        dir === "inbound"
          ? "func onInbound(authKey, pkt) {\n  owner := longestPrefixMatch(pkt.Src)\n  if owner != authKey { return DROP } // anti-spoof\n  deliver(pkt)\n}"
          : "func onOutbound(pkt) {\n  peer := longestPrefixMatch(pkt.Dst)\n  sendUDP(peer.Endpoint, encrypt(peer.PubKey, pkt))\n}";
      if (dir === "inbound") evalCkInbound();
      else evalCkOutbound();
    });
  });
  document.getElementById("btnCkEval").addEventListener("click", evalCkInbound);
  document.getElementById("btnCkRoute").addEventListener("click", evalCkOutbound);
  evalCkInbound();

  // =========================================================================
  // SLIDE 4: ROAMING & SCANNER SILENCE (DEEP DIVE MOVED TO deep-dive.html)
  // =========================================================================
  let on5G = false;
  function renderRoam(scannerHit) {
    const wifiLine = document.getElementById("roamWifiLine");
    const g5Line = document.getElementById("roam5gLine");
    const wifiBox = document.getElementById("roamWifiBox");
    const g5Box = document.getElementById("roam5gBox");
    const scanLine = document.getElementById("roamScanLine");
    const scanBox = document.getElementById("roamScanBox");
    const badge = document.getElementById("roamEndpointBadge");
    const btn = document.getElementById("btnRoamToggle");
    const status = document.getElementById("roamStatus");

    if (on5G) {
      wifiLine.setAttribute("stroke", "#3f3f46");
      wifiLine.setAttribute("stroke-width", "2");
      wifiLine.classList.remove("wire-flow");
      wifiBox.setAttribute("stroke", "#3f3f46");

      g5Line.setAttribute("stroke", "#0f9d68");
      g5Line.setAttribute("stroke-width", "3");
      g5Line.classList.add("wire-flow");
      g5Box.setAttribute("stroke", "#0f9d68");

      badge.textContent = "Alice endpoint: 203.0.113.77:41234";
      btn.textContent = "Switch Alice: 5G → Wi-Fi";
    } else {
      g5Line.setAttribute("stroke", "#3f3f46");
      g5Line.setAttribute("stroke-width", "2");
      g5Line.classList.remove("wire-flow");
      g5Box.setAttribute("stroke", "#3f3f46");

      wifiLine.setAttribute("stroke", "#0f9d68");
      wifiLine.setAttribute("stroke-width", "3");
      wifiLine.classList.add("wire-flow");
      wifiBox.setAttribute("stroke", "#0f9d68");

      badge.textContent = "Alice endpoint: 198.51.100.10:51820";
      btn.textContent = "Switch Alice: Wi-Fi → 5G";
    }

    if (scannerHit) {
      scanLine.setAttribute("stroke", "#dc2626");
      scanBox.setAttribute("stroke", "#dc2626");
      status.className = "status-banner is-bad";
      status.textContent = "SCANNER PROBED UDP :51820 -> 0 bytes returned. Endpoint untouched (invalid AEAD tag).";
    } else {
      scanLine.setAttribute("stroke", "#3f3f46");
      scanBox.setAttribute("stroke", "#3f3f46");
      status.className = "status-banner is-ok";
      status.textContent = on5G
        ? "ROAMED TO 5G: Valid encrypted frame arrived from 203.0.113.77 -> Bob updated endpoint with zero reconnect."
        : "Tunnel active on Wi-Fi (198.51.100.10) — zero drops if Alice switches networks.";
    }
  }

  document.getElementById("btnRoamToggle").addEventListener("click", () => {
    on5G = !on5G;
    renderRoam(false);
  });
  document.getElementById("btnRoamScan").addEventListener("click", () => {
    renderRoam(true);
  });

  // =========================================================================
  // SLIDE 5: WIREGUARD WALL MESH SLIDER
  // =========================================================================
  const wallSlider = document.getElementById("wallSlider");
  const wallSvg = document.getElementById("wallMeshSvg");

  function updateWall() {
    const n = Number(wallSlider.value);
    const stanzas = n * (n - 1);
    const natNodes = Math.max(0, n - 1);
    const deadlocks = (natNodes * (natNodes - 1)) / 2;

    document.getElementById("wallNodesReadout").textContent = `${n} nodes`;
    document.getElementById("wallStanzas").textContent = stanzas.toLocaleString();
    document.getElementById("wallAddEdits").textContent = String(n);
    document.getElementById("wallDeadlocks").textContent = deadlocks.toLocaleString();

    const drawN = Math.min(n, 20);
    const cx = 210, cy = 100, rx = 155, ry = 76;
    const pts = [];
    for (let i = 0; i < drawN; i++) {
      const a = (i / drawN) * Math.PI * 2 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    let edges = "";
    const edgeOpacity = Math.max(0.14, 0.55 - drawN * 0.02);
    for (let i = 0; i < drawN; i++) {
      for (let j = i + 1; j < drawN; j++) {
        edges += `<line x1="${pts[i][0].toFixed(1)}" y1="${pts[i][1].toFixed(1)}" x2="${pts[j][0].toFixed(1)}" y2="${pts[j][1].toFixed(1)}" stroke="#d6157f" stroke-opacity="${edgeOpacity.toFixed(2)}" stroke-width="1" />`;
      }
    }
    let dots = "";
    for (let i = 0; i < drawN; i++) {
      dots += `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${i === 0 ? 5.5 : 4}" fill="${i === 0 ? "#ffffff" : "#f8d7e5"}" />`;
    }
    const capNote = n > 20 ? `<text x="210" y="194" text-anchor="middle" fill="#a1a1aa" font-size="10.5">Showing 20 of ${n} nodes (${stanzas.toLocaleString()} total peer configs)</text>` : "";
    wallSvg.innerHTML = edges + dots + capNote;
  }
  wallSlider.addEventListener("input", updateWall);
  updateWall();

  // =========================================================================
  // SLIDE 6: TAILSCALE CONTROL PLANE
  // =========================================================================
  function randKey() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let s = "";
    for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  const extraNames = ["prod-api", "office-nas", "ci-runner", "staging-db", "dev-mac"];
  const cpState = {
    rev: 2,
    nextHost: 3,
    nodes: [
      { name: "alice-laptop", ip: "100.64.0.1", nodeKey: "dEDjb3xD" },
      { name: "bob-phone", ip: "100.64.0.2", nodeKey: "iQCjBtgl" }
    ]
  };

  function renderCP(msg, cls = "is-ok") {
    document.getElementById("cpRevBadge").textContent = `NetMap Revision ${cpState.rev}`;
    document.getElementById("cpTableBody").innerHTML = cpState.nodes
      .map(
        (n) => `<tr>
          <td><strong>${n.name}</strong></td>
          <td><code>${n.ip}</code></td>
          <td><code>${n.nodeKey}...</code></td>
          <td><span style="color:var(--muted)">Never uploaded</span></td>
        </tr>`
      )
      .join("");
    const st = document.getElementById("cpStatus");
    st.className = `status-banner ${cls}`;
    st.textContent = msg;
  }

  document.getElementById("btnCpAdd").addEventListener("click", () => {
    const name = extraNames[(cpState.nextHost - 3) % extraNames.length];
    const ip = `100.64.0.${cpState.nextHost++}`;
    cpState.nodes.push({ name, ip, nodeKey: randKey() });
    cpState.rev++;
    renderCP(`Added ${name} (${ip}). Coord pushed NetMap rev ${cpState.rev} to all ${cpState.nodes.length} nodes automatically.`);
  });

  document.getElementById("btnCpRotate").addEventListener("click", () => {
    const bob = cpState.nodes.find((n) => n.name === "bob-phone");
    if (!bob) return;
    bob.nodeKey = randKey();
    cpState.rev++;
    renderCP(`Rotated Bob's WireGuard NodeKey to ${bob.nodeKey}... — MachineKey and IP (${bob.ip}) stayed unchanged.`);
  });

  document.getElementById("btnCpRevoke").addEventListener("click", () => {
    if (cpState.nodes.length <= 2) {
      renderCP("Keep at least Alice and Bob in the demo — add a node first to test revocation.", "is-warn");
      return;
    }
    const removed = cpState.nodes.pop();
    cpState.rev++;
    renderCP(`Revoked ${removed.name} (${removed.ip}). Next NetMap removes its WireGuard peer from every remaining node immediately.`, "is-warn");
  });

  renderCP("O(1) control updates — NetMap syncs automatically to every peer.");

  // =========================================================================
  // SLIDE 7: NAT TRAVERSAL & BIRTHDAY PARADOX
  // =========================================================================
  const portGrid = document.getElementById("portGrid");
  const GRID_CELLS = 192; // 32 x 6 visual buckets representing the 64,511 port space
  function buildPortGrid() {
    portGrid.innerHTML = Array.from({ length: GRID_CELLS }, () => `<div class="port-cell"></div>`).join("");
  }
  buildPortGrid();

  const natTravResult = document.getElementById("natTravResult");

  document.getElementById("btnNatPunch").addEventListener("click", () => {
    buildPortGrid();
    const a = document.getElementById("natModeA").value;
    const b = document.getElementById("natModeB").value;
    const cells = portGrid.children;

    if (a === "EIM" && b === "EIM") {
      cells[42].classList.add("is-hit");
      natTravResult.className = "status-banner is-ok";
      natTravResult.textContent =
        "DIRECT UDP SUCCEEDED (2 packets): Both NATs are Easy (EIM), so STUN's observed ports match the peer-bound ports. Both pinholes open simultaneously.";
    } else if (a === "EDM" && b === "EDM") {
      cells[28].classList.add("is-easy");
      cells[139].classList.add("is-hard");
      natTravResult.className = "status-banner is-bad";
      natTravResult.textContent =
        "STALEMATE (Hard <-> Hard): Both routers picked brand-new external ports for each other than STUN saw. Neither pinhole matches — Tailscale routes via DERP.";
    } else {
      cells[42].classList.add("is-easy");
      cells[155].classList.add("is-hard");
      natTravResult.className = "status-banner is-bad";
      natTravResult.textContent =
        "NAIVE 1-TO-1 FAILED (Easy <-> Hard): The Hard NAT allocated a different external port for the peer than STUN observed. Now try step 2: Birthday Paradox Spray!";
    }
  });

  document.getElementById("btnNatBirthday").addEventListener("click", () => {
    buildPortGrid();
    const a = document.getElementById("natModeA").value;
    const b = document.getElementById("natModeB").value;
    const cells = portGrid.children;

    if (a === "EDM" && b === "EDM") {
      natTravResult.className = "status-banner is-warn";
      natTravResult.textContent =
        "Both sides are Hard NAT (EDM), so neither side has a stable known port to target. MagicSock stays safely on DERP (TCP/443).";
      return;
    }

    // Visualize Easy spraying ~512 ports (mapped onto ~36 visual buckets) vs Hard probing until hit
    const easySet = new Set();
    while (easySet.size < 36) easySet.add(Math.floor(Math.random() * GRID_CELLS));
    easySet.forEach((idx) => cells[idx].classList.add("is-easy"));

    let hitIdx = -1;
    let probes = 0;
    for (let i = 0; i < 40; i++) {
      probes++;
      const pick = Math.floor(Math.random() * GRID_CELLS);
      if (easySet.has(pick)) {
        hitIdx = pick;
        cells[pick].className = "port-cell is-hit";
        break;
      }
      cells[pick].classList.add("is-hard");
    }
    const realPort = 10000 + Math.floor(Math.random() * 50000);
    const estProbes = probes * 12;
    if (hitIdx >= 0) {
      natTravResult.className = "status-banner is-ok";
      natTravResult.textContent = `BIRTHDAY COLLISION HIT on port ${realPort} after ~${estProbes} Hard-NAT probes against 512 Easy-NAT pinholes (magenta cell). Direct UDP tunnel established!`;
    } else {
      natTravResult.className = "status-banner is-warn";
      natTravResult.textContent = "Rare miss (~1.7% chance) — click again to run another spray batch!";
    }
  });

  // =========================================================================
  // SLIDE 8: DERP & MAGICSOCK
  // =========================================================================
  const msState = {
    direct: false,
    directCount: 0,
    derpCount: 0,
    seq: 1,
    logs: []
  };

  function renderMs() {
    const badge = document.getElementById("msPathBadge");
    badge.textContent = msState.direct ? "DIRECT (UDP)" : "DERP (TCP/443)";
    badge.style.color = msState.direct ? "var(--ok)" : "var(--warn)";
    document.getElementById("msCounters").textContent = `Direct: ${msState.directCount} · DERP: ${msState.derpCount}`;

    const derpPath = document.getElementById("msDerpPath");
    const directPath = document.getElementById("msDirectPath");
    const directLbl = document.getElementById("msDirectLabel");

    if (msState.direct) {
      derpPath.setAttribute("stroke", "#3f3f46");
      derpPath.classList.remove("wire-flow");
      directPath.setAttribute("stroke", "#0f9d68");
      directPath.setAttribute("stroke-width", "3.5");
      directPath.classList.add("wire-flow");
      directLbl.textContent = "Direct UDP: active (lowest latency)";
      directLbl.setAttribute("fill", "#0f9d68");
    } else {
      derpPath.setAttribute("stroke", "#d97706");
      derpPath.classList.add("wire-flow");
      directPath.setAttribute("stroke", "#3f3f46");
      directPath.setAttribute("stroke-width", "2");
      directPath.classList.remove("wire-flow");
      directLbl.textContent = "Direct UDP: pinholes closed";
      directLbl.setAttribute("fill", "#a1a1aa");
    }
    if (msState.logs.length) {
      document.getElementById("msLog").textContent = msState.logs.slice(-6).join("\n");
    }
  }

  document.getElementById("btnMsSend").addEventListener("click", () => {
    const n = msState.seq++;
    if (msState.direct) {
      msState.directCount++;
      msState.logs.push(`Frame #${n} [wg-ciphertext] -> DIRECT UDP (DERP untouched)`);
    } else {
      msState.derpCount++;
      msState.logs.push(`Frame #${n} [wg-ciphertext] -> DERP TCP/443 (forwarded by NodeKey, zero stall)`);
    }
    renderMs();
  });

  document.getElementById("btnMsUpgrade").addEventListener("click", () => {
    msState.direct = true;
    msState.logs.push("Disco: Alice -> DERP -> Bob CallMeMaybe (candidates)");
    msState.logs.push("Disco: Simultaneous UDP Ping -> Bob replies Pong -> UPGRADED to DIRECT UDP!");
    renderMs();
  });

  document.getElementById("btnMsBreak").addEventListener("click", () => {
    msState.direct = false;
    msState.logs.push("NAT rebooted! Direct UDP timed out -> MagicSock fell back to DERP seamlessly.");
    renderMs();
  });

  // =========================================================================
  // SLIDE 9: TAILNET FEATURES
  // =========================================================================
  document.querySelectorAll("[data-tn-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.tnTab;
      document.querySelectorAll("[data-tn-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
      document.getElementById("tnTabAcl").style.display = t === "acl" ? "grid" : "none";
      document.getElementById("tnTabRoute").style.display = t === "route" ? "grid" : "none";
      document.getElementById("tnTabLock").style.display = t === "lock" ? "grid" : "none";
    });
  });

  function evalAcl() {
    const caller = document.getElementById("aclCaller").value;
    const port = document.getElementById("aclPort").value;
    const res = document.getElementById("aclResult");
    if (caller === "eng" && port === "5432") {
      res.className = "status-banner is-ok";
      res.textContent = "ALLOWED at prod-db: WireGuard proved sender is eng-laptop (100.64.0.10), and TCP:5432 matches prod-db's compiled NetMap PacketFilter.";
    } else {
      res.className = "status-banner is-bad";
      res.textContent = `DENIED at prod-db: ${caller === "eng" ? "eng-laptop" : "intern-laptop"} -> TCP:${port} is dropped locally by prod-db's PacketFilter (no central firewall needed).`;
    }
  }
  document.getElementById("btnAclEval").addEventListener("click", evalAcl);
  evalAcl();

  const dnsInput = document.getElementById("dnsQuery");
  const routeResult = document.getElementById("routeResult");
  function evalRoute() {
    const q = dnsInput.value.trim().toLowerCase();
    if (q === "prod-db" || q === "prod-db.tail.ts.net" || q === "100.64.0.50") {
      routeResult.className = "status-banner is-ok";
      routeResult.innerHTML = "<strong>MagicDNS + Direct Peer:</strong> <code>prod-db</code> -> <code>100.64.0.50/32</code> -> direct WireGuard tunnel to <code>prod-db</code>.";
    } else if (q.startsWith("192.168.10.")) {
      routeResult.className = "status-banner is-ok";
      routeResult.innerHTML = `<strong>Subnet Router:</strong> <code>${q}</code> matches <code>192.168.10.0/24</code> advertised by <code>office-gw</code> (LAN device needs no Tailscale installed).`;
    } else {
      routeResult.className = "status-banner is-warn";
      routeResult.innerHTML = `<strong>Exit Node:</strong> <code>${q || "1.1.1.1"}</code> falls through to <code>0.0.0.0/0</code> -> full-tunnel internet egress via <code>exit-sg</code>.`;
    }
  }
  dnsInput.addEventListener("input", evalRoute);
  document.querySelectorAll("[data-route-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      dnsInput.value = b.dataset.routePreset;
      evalRoute();
    });
  });
  evalRoute();

  document.getElementById("btnLockLegit").addEventListener("click", () => {
    document.getElementById("lockLog").textContent =
      "Peer: prod-db (NodeKey=mAmST1+2...)\nTailnet Lock sig: ed25519(authorityPriv, NodeKey) -> VALID\nAction: Peer admitted into Alice's WireGuard table.";
    const lr = document.getElementById("lockResult");
    lr.className = "status-banner is-ok";
    lr.textContent = "VERIFIED: Cryptographic attestation matches your trusted signing key.";
  });

  document.getElementById("btnLockRogue").addEventListener("click", () => {
    document.getElementById("lockLog").textContent =
      "Peer: rogue-node (NodeKey=79EmOxtM...) injected by compromised Coord!\nTailnet Lock sig: <missing or invalid>\nAction: REJECTED — Alice refuses to add peer to WireGuard.";
    const lr = document.getElementById("lockResult");
    lr.className = "status-banner is-bad";
    lr.textContent = "BLOCKED BY TAILNET LOCK: Even a fully compromised Coordination Server cannot silently join an unauthorized device to your tailnet.";
  });

  // =========================================================================
  // SLIDE 10: STACK LAYER INSPECTOR
  // =========================================================================
  const layerSpecs = {
    tailnet: {
      title: "Policy, DNS, Routing & Tailnet Lock",
      cmd: "make lab-07",
      owns: "Receiver ACLs, MagicDNS, Subnet Routers, Exit Nodes, Ed25519 Tailnet Lock.",
      breaks: "Without it: open mesh, raw 100.64.x.y IPs, blind trust in Coord.",
      code: "EvaluateInboundACL(rules, pkt)      // enforced at receiver\nResolveTailnetRoute(targets, dst)   // /32 > /24 subnet > /0 exit\nVerifyPeer(authorityPub, pub, sig)  // Ed25519 Tailnet Lock"
    },
    control: {
      title: "Control Plane (Coord & NetMap)",
      cmd: "make lab-04",
      owns: "Machine/Node/Disco keys, 100.64.0.0/10 IPAM, real-time NetMap fan-out.",
      breaks: "Without it: hand-editing N × (N − 1) static wg0.conf files.",
      code: "coord.Register(name, machinePub, nodePub, discoPub, derp, eps)\ncoord.RotateNodeKey(machinePub, newNodePub)\ncoord.Revoke(stolenMachinePub) // O(1) push to all peers"
    },
    magicsock: {
      title: "DERP Relays, Disco & MagicSock",
      cmd: "make lab-06",
      owns: "Instant TCP/443 relay, background Disco probes, live upgrade to direct UDP.",
      breaks: "Without it: Hard-NAT pairs fail, UDP-blocking firewalls break tunnels.",
      code: "alice.Send(bobPub, wgFrame)       // instant via DERP (TCP/443)\nalice.StartPathUpgrade(bobPub)    // Disco CallMeMaybe -> Ping/Pong\nalice.Send(bobPub, wgFrame2)      // upgraded to DIRECT UDP!"
    },
    nat: {
      title: "NAT Traversal & Birthday Paradox",
      cmd: "make lab-05",
      owns: "EIM/EDM detection via STUN, simultaneous UDP hole punching, birthday spray.",
      breaks: "Without it: NAT-to-NAT deadlock forces 100% relayed traffic.",
      code: "SimultaneousPunch(easyA, intA, easyB, intB, stun) // 2 packets\nBirthdayPunch(easyA, intA, hardB, intB, 512, 512) // >98% hit"
    },
    wg: {
      title: "WireGuard Data Plane",
      cmd: "make lab-01 && make lab-02",
      owns: "Cryptokey Routing (AllowedIPs), 1-RTT Noise_IK, silent drop, roaming.",
      breaks: "Without it: no fast, auditable end-to-end encrypted transport.",
      code: "router.ValidateInbound(authPeerKey, pkt) // LPM reverse-path check\nalice.Initiate(bobPub)                   // X25519 + BLAKE2s + ChaCha20\nbob.Open(new5GAddr, transportMsg)        // authenticated roaming"
    }
  };

  function selectLayer(key) {
    const spec = layerSpecs[key];
    document.querySelectorAll("[data-layer]").forEach((b) => b.classList.toggle("is-active", b.dataset.layer === key));
    document.getElementById("layerDetailTitle").textContent = spec.title;
    document.getElementById("layerDetailCmd").textContent = spec.cmd;
    document.getElementById("layerDetailOwns").textContent = spec.owns;
    document.getElementById("layerDetailBreaks").textContent = spec.breaks;
    document.getElementById("layerDetailCode").textContent = spec.code;
  }

  document.querySelectorAll("[data-layer]").forEach((btn) => {
    btn.addEventListener("click", () => selectLayer(btn.dataset.layer));
  });
  selectLayer("tailnet");

  // Init from URL hash if present
  const m = window.location.hash.match(/^#slide-(\d+)$/);
  goTo(m ? Number(m[1]) - 1 : 0);
})();
