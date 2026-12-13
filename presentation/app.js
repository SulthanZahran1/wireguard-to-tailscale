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
        "Click the topology toggle live: WireGuard gives fast direct encrypted tunnels, and Tailscale adds the control plane + NAT traversal."
      ],
      qa: "Audience question to expect: 'Wait, isn't Tailscale still centralized?' Answer: Control plane is centralized, data plane is peer-to-peer (Slide 6)."
    },
    {
      points: [
        "Everything in WireGuard and Tailscale builds on three simple building blocks — no prior networking background needed.",
        "CIDR /N freezes the first N of 32 bits (/32 = 1 machine, /16 = 65,536, /0 = whole internet).",
        "Click Send Outbound -> VPS to show outer public UDP vs encrypted inner IP, then click Stranger Probes Router to show NAT dropping unsolicited inbound traffic."
      ],
      qa: "Need to prove CIDR bit math live? Click 'Deep dive: CIDR & NAT Lab' to jump straight to the interactive matcher."
    },
    {
      points: [
        "WireGuard binds each peer's public key to AllowedIPs. That single table runs both outbound (pick peer key) and inbound (verify inner source IP).",
        "Click Mallory spoofs Src 10.0.0.2: even though 10.0.0.2 sits inside Mallory's /24, Alice owns 10.0.0.2/32 — longest-prefix match wins, so WireGuard drops it."
      ],
      qa: "For engineers asking to see the exact Go rule, click 'Deep dive: AllowedIPs & Code'."
    },
    {
      points: [
        "WireGuard uses UDP instead of TCP so inner TCP apps don't trigger TCP-over-TCP retry storms on packet loss.",
        "Click Switch Wi-Fi -> 5G: because UDP has no connection pinned to one IP, Bob silently updates Alice's endpoint after authenticating her packet.",
        "Click Probe with Scanner: invalid packets get zero bytes back, making UDP :51820 invisible to port scanners."
      ],
      qa: "Noise_IK cryptography, sliding replay bitmap, and the 1-line roaming order bug live in the Lab 02 Deep-Dive article."
    },
    {
      points: [
        "WireGuard gives you a rock-solid encrypted pipe — and stops there on purpose. Scaling raw WireGuard across teams hits four walls.",
        "Drag the fleet slider up to 40+ nodes: an N-node mesh needs N*(N-1) peer entries, and adding one laptop touches every other machine.",
        "Two firewalled devices behind home Wi-Fi and 5G sit in NAT-to-NAT deadlock with no way to initiate raw WireGuard."
      ],
      qa: "Emphasize that WireGuard isn't broken — it deliberately leaves coordination and NAT traversal to a higher layer."
    },
    {
      points: [
        "Tailscale splits the system cleanly: a central Coordination Server pushes NetMap updates, while your packets still travel direct over WireGuard.",
        "Three distinct keys: MachineKey (device identity), NodeKey (rotatable WireGuard key), and DiscoKey (path discovery).",
        "Click Rotate Bob's NodeKey: O(1) control update pushes NetMap rev to every peer — private keys never touch the server."
      ],
      qa: "Coord sees who may talk — never what they say."
    },
    {
      points: [
        "Click through all three NAT pairs: Easy <-> Easy connects directly in 2 simultaneous UDP packets using STUN.",
        "Easy <-> Hard fails naive STUN because Hard NAT picks a fresh external port per destination — Tailscale breaks through via the Birthday Paradox (512 x 512 over 64,511 ports = >98% collision).",
        "Hard <-> Hard cannot punch directly — which sets up DERP on the very next slide."
      ],
      qa: "Click 'Deep dive: NAT Port Grid Lab' to run the live 192-cell port collision visualizer."
    },
    {
      points: [
        "Waiting for hole punching before sending packet #1 feels slow and fragile. Tailscale flips the order with DERP and MagicSock.",
        "Packet #1 ships immediately over DERP (TCP/443 — rarely blocked, sees only ciphertext). Click Upgrade via Disco to flip live to Direct UDP, then Reboot NAT to show zero-drop fallback."
      ],
      qa: "Can DERP read traffic? Never — frames are already WireGuard-encrypted end-to-end."
    },
    {
      points: [
        "Click through all 4 rows: Receiver ACLs avoid central firewall hairpins; MagicDNS resolves short names locally; Subnets and Exit Nodes are literally just AllowedIPs routes.",
        "End on Tailnet Lock: Ed25519 signatures stop even a compromised Coordination Server from silently injecting a rogue peer."
      ],
      qa: "Click 'Deep dive: Policy & Lock Sandbox' to live-test ACLs and a simulated Coordination Server hack."
    },
    {
      points: [
        "Click through the 5 stack layers to tie the entire story together from WireGuard up to Tailnet Lock.",
        "Each layer links straight to its interactive deep-dive section and runnable `make lab-0X` Go program."
      ],
      qa: "Closing line: WireGuard is the engine; Tailscale is the transmission, steering, and GPS."
    }
  ];

  let current = 0;

  function renderNotes() {
    const note = speakerNotes[current];
    if (!note) return;
    notesBody.innerHTML = `
      <div class="lab-sub">Slide ${current + 1}: ${slides[current].dataset.title}</div>
      <ul class="point-list">
        ${note.points.map((p) => `<li>${p}</li>`).join("")}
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
  document.getElementById("btnCloseOverview").addEventListener("click", () => toggleOverview(false));

  document.getElementById("btnFull").addEventListener("click", () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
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

  // --- SLIDE 1: HERO TOPOLOGY ---
  function setHeroMode(mode) {
    const isMesh = mode === "mesh";
    document.getElementById("heroMeshGroup").style.display = isMesh ? "" : "none";
    document.getElementById("heroHubGroup").style.display = isMesh ? "none" : "";
    document.getElementById("heroTopoTitle").textContent = isMesh ? "Peer-to-Peer Mesh" : "Traditional Hub VPN";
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

  // --- SLIDE 2: ENVELOPE + NAT ---
  const natOuterFlow = document.getElementById("natOuterFlow");
  const natInnerFlow = document.getElementById("natInnerFlow");
  const natSimStatus = document.getElementById("natSimStatus");
  const primBadge = document.getElementById("primBadge");

  document.getElementById("btnNatSend").addEventListener("click", () => {
    primBadge.textContent = "Home NAT: pinhole open for VPS";
    natOuterFlow.textContent = "198.51.100.42:49152 → 203.0.113.5:51820";
    natInnerFlow.textContent = '10.0.0.1 → 10.0.0.2 ("GET /health")';
    natSimStatus.className = "status-banner is-ok";
    natSimStatus.textContent = "DELIVERED: Router mapped LAN port → public :49152 and saved a sticky note for replies from VPS.";
  });

  document.getElementById("btnNatStranger").addEventListener("click", () => {
    primBadge.textContent = "Home NAT: unsolicited packet dropped";
    natOuterFlow.textContent = "198.51.100.99:40000 → 198.51.100.42:49152";
    natInnerFlow.textContent = "(unsolicited inbound UDP)";
    natSimStatus.className = "status-banner is-bad";
    natSimStatus.textContent = "DROPPED: Stranger has no sticky note in the NAT table, so the router discards it.";
  });

  // --- SLIDE 3: CRYPTOKEY ROUTING ---
  function setCkVisual(spoof) {
    const aLine = document.getElementById("ckAliceLine");
    const mLine = document.getElementById("ckMalloryLine");
    const aBox = document.getElementById("ckAliceBox");
    const mBox = document.getElementById("ckMalloryBox");
    const res = document.getElementById("ckResult");

    if (spoof) {
      aLine.setAttribute("stroke", "#a1a1aa");
      aLine.setAttribute("stroke-width", "2");
      aLine.classList.remove("wire-flow");
      aBox.setAttribute("stroke", "#09090b");
      aBox.setAttribute("fill", "#ffffff");

      mLine.setAttribute("stroke", "#dc2626");
      mLine.setAttribute("stroke-width", "3");
      mLine.classList.add("wire-flow");
      mBox.setAttribute("stroke", "#dc2626");
      mBox.setAttribute("fill", "#fdecec");

      res.className = "status-banner is-bad";
      res.textContent = "DROP: Decrypted with Mallory's key, but longest-prefix match for 10.0.0.2 belongs to Alice (/32).";
    } else {
      mLine.setAttribute("stroke", "#a1a1aa");
      mLine.setAttribute("stroke-width", "2");
      mLine.classList.remove("wire-flow");
      mBox.setAttribute("stroke", "#09090b");
      mBox.setAttribute("fill", "#ffffff");

      aLine.setAttribute("stroke", "#0f9d68");
      aLine.setAttribute("stroke-width", "3");
      aLine.classList.add("wire-flow");
      aBox.setAttribute("stroke", "#0f9d68");
      aBox.setAttribute("fill", "#e6f6ef");

      res.className = "status-banner is-ok";
      res.textContent = "ACCEPT: Decrypted with Alice's key, and LPM(10.0.0.2) resolves to Alice (10.0.0.2/32).";
    }
  }
  document.getElementById("btnCkAlice").addEventListener("click", () => setCkVisual(false));
  document.getElementById("btnCkSpoof").addEventListener("click", () => setCkVisual(true));

  // --- SLIDE 4: ROAMING & SILENCE ---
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
      status.textContent = "SCANNER PROBED UDP :51820 -> 0 bytes returned. Endpoint untouched.";
    } else {
      scanLine.setAttribute("stroke", "#3f3f46");
      scanBox.setAttribute("stroke", "#3f3f46");
      status.className = "status-banner is-ok";
      status.textContent = on5G
        ? "ROAMED TO 5G: Valid encrypted frame arrived from 203.0.113.77 -> zero reconnect."
        : "Tunnel active on Wi-Fi — SSH stays connected if Alice's IP changes.";
    }
  }
  document.getElementById("btnRoamToggle").addEventListener("click", () => {
    on5G = !on5G;
    renderRoam(false);
  });
  document.getElementById("btnRoamScan").addEventListener("click", () => renderRoam(true));

  // --- SLIDE 5: WIREGUARD WALL ---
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
    wallSvg.innerHTML = edges + dots;
  }
  wallSlider.addEventListener("input", updateWall);
  updateWall();

  // --- SLIDE 6: CONTROL PLANE ---
  let cpRev = 2;
  function randKey() {
    const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let s = "";
    for (let i = 0; i < 8; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  document.getElementById("btnCpRotate").addEventListener("click", () => {
    cpRev++;
    const k = randKey();
    document.getElementById("cpRevBadge").textContent = `NetMap rev ${cpRev}`;
    document.getElementById("cpCoordSub").textContent = `Pushes NetMap rev ${cpRev} (public keys only)`;
    document.getElementById("cpBobKeySvg").textContent = `Node: ${k}…`;
    document.getElementById("cpStatus").textContent = `Rotated Bob's WireGuard key to ${k}… — Alice synced automatically in O(1).`;
  });

  // --- SLIDE 7: NAT TRAVERSAL ---
  const natCases = {
    ee: {
      badge: "Scenario: Easy ↔ Easy",
      method: "STUN",
      pkts: "2",
      hit: "Direct",
      cls: "is-ok",
      msg: "Both routers keep stable ports — simultaneous UDP probes open both pinholes in 2 packets."
    },
    eh: {
      badge: "Scenario: Easy ↔ Hard",
      method: "Birthday",
      pkts: "~720",
      hit: ">98%",
      cls: "is-ok",
      msg: "Naive 1-to-1 STUN fails, so Easy sprays 512 ports while Hard opens 512 sockets — birthday collision punches through!"
    },
    hh: {
      badge: "Scenario: Hard ↔ Hard",
      method: "DERP",
      pkts: "Relay",
      hit: "Fallback",
      cls: "is-warn",
      msg: "Neither router has a predictable port — Tailscale routes encrypted WireGuard seamlessly over DERP (next slide)."
    }
  };
  document.querySelectorAll("[data-nat-case]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = natCases[btn.dataset.natCase];
      document.getElementById("natModeBadge").textContent = c.badge;
      document.getElementById("natMethodVal").textContent = c.method;
      document.getElementById("natPktsVal").textContent = c.pkts;
      document.getElementById("natHitVal").textContent = c.hit;
      const el = document.getElementById("natCaseResult");
      el.className = `status-banner ${c.cls}`;
      el.textContent = c.msg;
    });
  });

  // --- SLIDE 8: DERP & MAGICSOCK ---
  function renderMs(direct) {
    const badge = document.getElementById("msPathBadge");
    const derpPath = document.getElementById("msDerpPath");
    const directPath = document.getElementById("msDirectPath");
    const directLbl = document.getElementById("msDirectLabel");
    const st = document.getElementById("msStatus");

    badge.textContent = direct ? "DIRECT (UDP)" : "DERP (TCP/443)";
    badge.style.color = direct ? "var(--ok)" : "var(--warn)";

    if (direct) {
      derpPath.setAttribute("stroke", "#3f3f46");
      derpPath.classList.remove("wire-flow");
      directPath.setAttribute("stroke", "#0f9d68");
      directPath.setAttribute("stroke-width", "3.5");
      directPath.classList.add("wire-flow");
      directLbl.textContent = "Direct UDP: active (lowest latency)";
      directLbl.setAttribute("fill", "#0f9d68");
      st.className = "status-banner is-ok";
      st.textContent = "UPGRADED: Disco Pong confirmed bidirectional UDP — WireGuard never even restarted.";
    } else {
      derpPath.setAttribute("stroke", "#d97706");
      derpPath.classList.add("wire-flow");
      directPath.setAttribute("stroke", "#3f3f46");
      directPath.setAttribute("stroke-width", "2");
      directPath.classList.remove("wire-flow");
      directLbl.textContent = "Direct UDP: pinholes closed";
      directLbl.setAttribute("fill", "#a1a1aa");
      st.className = "status-banner is-warn";
      st.textContent = "FALLBACK TO DERP: NAT pinhole broke -> encrypted frames continue over TCP/443 without dropping the tunnel.";
    }
  }
  document.getElementById("btnMsUpgrade").addEventListener("click", () => renderMs(true));
  document.getElementById("btnMsBreak").addEventListener("click", () => renderMs(false));

  // --- SLIDE 9: TAILNET SUPERPOWERS ---
  const featSpecs = {
    acl: { cls: "is-ok", msg: "No central firewall bottleneck — prod-db evaluates compiled ACL rules locally after WireGuard decryption." },
    dns: { cls: "is-ok", msg: "Type ssh prod-db instead of 100.64.0.50 — MagicDNS resolves tailnet names locally on 100.100.100.100." },
    route: { cls: "is-ok", msg: "Subnet routers advertise LAN CIDRs (192.168.10.0/24); Exit Nodes advertise 0.0.0.0/0 — same AllowedIPs rule!" },
    lock: { cls: "is-bad", msg: "Even if the Coordination Server is hacked, Alice rejects any peer NodeKey missing a valid Ed25519 signature." }
  };
  document.querySelectorAll("[data-feat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-feat]").forEach((b) => b.classList.toggle("is-active", b === btn));
      const f = featSpecs[btn.dataset.feat];
      const banner = document.getElementById("featBanner");
      banner.className = `status-banner ${f.cls}`;
      banner.textContent = f.msg;
    });
  });

  // --- SLIDE 10: STACK SUMMARY ---
  const layerSpecs = {
    tailnet: {
      title: "Policy, DNS, Routing & Tailnet Lock",
      cmd: "make lab-07",
      owns: "Receiver ACLs, MagicDNS, Subnet Routers, Exit Nodes, Ed25519 Tailnet Lock.",
      breaks: "Without it: open mesh, raw 100.64.x.y IPs, blind trust in Coord.",
      href: "./deep-dive.html#tailnet-features"
    },
    control: {
      title: "Control Plane (Coord & NetMap)",
      cmd: "make lab-04",
      owns: "Machine/Node/Disco keys, 100.64.0.0/10 IPAM, real-time NetMap fan-out.",
      breaks: "Without it: hand-editing N × (N − 1) static wg0.conf files.",
      href: "./deep-dive.html#control-plane"
    },
    magicsock: {
      title: "DERP Relays, Disco & MagicSock",
      cmd: "make lab-06",
      owns: "Instant TCP/443 relay, background Disco probes, live upgrade to direct UDP.",
      breaks: "Without it: Hard-NAT pairs fail, UDP-blocking firewalls break tunnels.",
      href: "./deep-dive.html#derp-magicsock"
    },
    nat: {
      title: "NAT Traversal & Birthday Paradox",
      cmd: "make lab-05",
      owns: "EIM/EDM detection via STUN, simultaneous UDP hole punching, birthday spray.",
      breaks: "Without it: NAT-to-NAT deadlock forces 100% relayed traffic.",
      href: "./deep-dive.html#nat-traversal"
    },
    wg: {
      title: "WireGuard Data Plane",
      cmd: "make lab-01 && make lab-02",
      owns: "Cryptokey Routing (AllowedIPs), 1-RTT Noise_IK, silent drop, roaming.",
      breaks: "Without it: no fast, auditable end-to-end encrypted transport.",
      href: "./deep-dive.html#cryptokey"
    }
  };

  function selectLayer(key) {
    const spec = layerSpecs[key];
    document.querySelectorAll("[data-layer]").forEach((b) => b.classList.toggle("is-active", b.dataset.layer === key));
    document.getElementById("layerDetailTitle").textContent = spec.title;
    document.getElementById("layerDetailCmd").textContent = spec.cmd;
    document.getElementById("layerDetailOwns").textContent = spec.owns;
    document.getElementById("layerDetailBreaks").textContent = spec.breaks;
    document.getElementById("layerDeepLink").setAttribute("href", spec.href);
  }
  document.querySelectorAll("[data-layer]").forEach((btn) => {
    btn.addEventListener("click", () => selectLayer(btn.dataset.layer));
  });
  selectLayer("tailnet");

  const m = window.location.hash.match(/^#slide-(\d+)$/);
  goTo(m ? Number(m[1]) - 1 : 0);
})();
