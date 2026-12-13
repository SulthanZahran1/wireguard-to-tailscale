(() => {
  "use strict";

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

  function renderPipe(el, steps) {
    el.innerHTML = steps
      .map(
        (s) => `
      <div class="pipe-step ${s.cls || ""}">
        <span class="p-k">${s.kicker}</span>
        <strong>${s.title}</strong>
        <span>${s.body}</span>
      </div>`
      )
      .join("");
  }

  // --- Chapter 1: CIDR ---
  const cidrRules = [
    { prefix: "10.20.1.5/32", meaning: "Exact house (alice-laptop · 1 IP)", base: "10.20.1.5", bits: 32, owner: "alice-laptop" },
    { prefix: "10.20.0.0/16", meaning: "Whole office block (office-gw · 65,536 IPs)", base: "10.20.0.0", bits: 16, owner: "office-gw" },
    { prefix: "0.0.0.0/0", meaning: "Entire internet (exit-node · 4.29B IPs)", base: "0.0.0.0", bits: 0, owner: "exit-node" }
  ];
  const cidrInput = document.getElementById("ddCidrInput");
  const cidrBody = document.querySelector("#ddCidrTable tbody");
  const cidrStatus = document.getElementById("ddCidrStatus");

  function evalCidr() {
    const ipInt = parseIPv4(cidrInput.value);
    if (ipInt === null) {
      cidrStatus.className = "status is-bad";
      cidrStatus.textContent = "Enter a valid IPv4 address like 10.20.1.5.";
      return;
    }
    let best = null;
    const rows = cidrRules.map((r) => {
      const ok = matchPrefix(ipInt, parseIPv4(r.base), r.bits);
      if (ok && (!best || r.bits > best.bits)) best = r;
      return { ...r, ok };
    });
    cidrBody.innerHTML = rows
      .map((r) => {
        const win = best && best.prefix === r.prefix;
        return `<tr class="${win ? "is-match" : ""}">
          <td><code>${r.prefix}</code></td>
          <td>${r.meaning}</td>
          <td>${r.bits} / 32</td>
          <td>${win ? `<strong>Winner (${r.owner})</strong>` : r.ok ? "Also matches (too broad)" : "No match"}</td>
        </tr>`;
      })
      .join("");
    cidrStatus.className = "status is-ok";
    cidrStatus.textContent = `Most specific rule wins: ${cidrInput.value.trim()} goes to ${best.owner} via ${best.prefix}.`;
  }
  cidrInput.addEventListener("input", evalCidr);
  document.querySelectorAll("[data-dd-cidr]").forEach((b) => {
    b.addEventListener("click", () => {
      cidrInput.value = b.dataset.ddCidr;
      evalCidr();
    });
  });
  evalCidr();

  // --- Chapter 2 (Lab 01): Visual Cryptokey Security Check ---
  const ckScenes = {
    spoof: {
      peer: "alice",
      rowCls: "is-bad",
      code: "func onInbound(authKey, pkt) {\n  owner := longestPrefixMatch(pkt.Src)\n  if owner != authKey { return DROP } // anti-spoof\n  deliver(pkt)\n}",
      steps: [
        { kicker: "1. Decrypt Envelope", title: "Opened as Mallory", body: "Mallory used her real WireGuard key, so decryption succeeds.", cls: "is-ok" },
        { kicker: "2. Check Return Address", title: "Src = 10.0.0.2", body: "Table says House #2 (/32) belongs to Alice - not Mallory.", cls: "is-warn" },
        { kicker: "3. Compare Keys", title: "DROP (Spoof Blocked)", body: "Mallory's key ≠ Alice's key. Packet thrown away silently.", cls: "is-bad" }
      ],
      statusCls: "is-bad",
      status: "BLOCKED: Even though Mallory holds a valid key for the /24 street, Alice's exact /32 house overrides it."
    },
    alice: {
      peer: "alice",
      rowCls: "is-ok",
      code: "func onInbound(authKey, pkt) {\n  owner := longestPrefixMatch(pkt.Src)\n  if owner != authKey { return DROP }\n  deliver(pkt)\n}",
      steps: [
        { kicker: "1. Decrypt Envelope", title: "Opened as Alice", body: "Signature proves this envelope came from Alice's private key.", cls: "is-ok" },
        { kicker: "2. Check Return Address", title: "Src = 10.0.0.2", body: "Longest prefix match points to 10.0.0.2/32 (Alice).", cls: "is-ok" },
        { kicker: "3. Compare Keys", title: "ACCEPT & Deliver", body: "Alice's key == Alice's house. Delivered cleanly to your OS.", cls: "is-ok" }
      ],
      statusCls: "is-ok",
      status: "ACCEPTED: Cryptographic identity and inner source IP match cleanly."
    },
    "mallory-ok": {
      peer: "mallory",
      rowCls: "is-ok",
      code: "func onInbound(authKey, pkt) {\n  owner := longestPrefixMatch(pkt.Src)\n  if owner != authKey { return DROP }\n  deliver(pkt)\n}",
      steps: [
        { kicker: "1. Decrypt Envelope", title: "Opened as Mallory", body: "Envelope decrypts cleanly using Mallory's WireGuard key.", cls: "is-ok" },
        { kicker: "2. Check Return Address", title: "Src = 10.0.0.99", body: "No /32 rule claims #99, so Mallory's /24 street wins.", cls: "is-ok" },
        { kicker: "3. Compare Keys", title: "ACCEPT & Deliver", body: "Mallory's key == owner of #99. Delivered cleanly.", cls: "is-ok" }
      ],
      statusCls: "is-ok",
      status: "ACCEPTED: Mallory can legitimately send from any unclaimed house on her 10.0.0.0/24 street."
    },
    outbound: {
      peer: "exit",
      rowCls: "is-match",
      code: "func onOutbound(pkt) {\n  peer := longestPrefixMatch(pkt.Dst)\n  sendUDP(peer.Endpoint, encrypt(peer.PubKey, pkt))\n}",
      steps: [
        { kicker: "1. App Sends Packet", title: "Dst = 1.1.1.1", body: "Your browser wants a public internet address.", cls: "is-ok" },
        { kicker: "2. Look Up Table", title: "Matches 0.0.0.0/0", body: "Neither /32 nor /24 matches, so exit-node wins.", cls: "is-ok" },
        { kicker: "3. Lock & Ship", title: "Encrypted to Exit Node", body: "WireGuard wraps the packet in exit-node's public lock.", cls: "is-ok" }
      ],
      statusCls: "is-ok",
      status: "ROUTED: The exact same AllowedIPs table picks who to encrypt for outbound."
    }
  };

  function runCkScene(key) {
    const s = ckScenes[key];
    document.querySelectorAll("[data-ck-scene]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ckScene === key);
    });
    document.querySelectorAll("#ddCkRows tr").forEach((tr) => {
      tr.classList.remove("is-ok", "is-bad", "is-match");
      if (tr.dataset.peer === s.peer) tr.classList.add(s.rowCls);
    });
    document.getElementById("ddCkCode").textContent = s.code;
    renderPipe(document.getElementById("ddCkPipe"), s.steps);
    const res = document.getElementById("ddCkRes");
    res.className = `status ${s.statusCls}`;
    res.textContent = s.status;
  }
  document.querySelectorAll("[data-ck-scene]").forEach((b) => {
    b.addEventListener("click", () => runCkScene(b.dataset.ckScene));
  });
  runCkScene("spoof");

  // --- Chapter 3 (Lab 02a): Replay Checklist ---
  const seen = new Set();
  let maxSeen = -1;
  const bitmapRow = document.getElementById("bitmapRow");
  const replayStatus = document.getElementById("replayStatus");

  function renderBitmap() {
    bitmapRow.innerHTML = Array.from({ length: 12 }, (_, i) => {
      const ok = seen.has(i);
      return `<div class="bit-cell ${ok ? "is-seen" : ""}"><span>#${i}</span><small>${ok ? "1" : "0"}</small></div>`;
    }).join("");
  }
  document.querySelectorAll("[data-ctr]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const c = Number(btn.dataset.ctr);
      if (seen.has(c)) {
        replayStatus.className = "status is-bad";
        replayStatus.textContent = `SILENT DROP on #${c}: bit is already 1 - copycat replay blocked with 0 bytes replied.`;
      } else {
        const ooo = c < maxSeen;
        seen.add(c);
        if (c > maxSeen) maxSeen = c;
        replayStatus.className = "status is-ok";
        replayStatus.textContent = ooo
          ? `ACCEPTED #${c}: arrived late behind #${maxSeen}, but bit was still 0 -> flipped to 1.`
          : `ACCEPTED #${c}: fresh postcard counter -> bit flipped 0 to 1.`;
      }
      renderBitmap();
    });
  });
  document.getElementById("btnReplayReset").addEventListener("click", () => {
    seen.clear();
    maxSeen = -1;
    replayStatus.className = "status";
    replayStatus.textContent = "Checklist reset. Try #0 -> #2 -> #1, then Replay #0.";
    renderBitmap();
  });
  renderBitmap();

  // --- Chapter 3 (Lab 02b): Visual Roaming & 1-Line Hijack Simulator ---
  let roamBug = false;
  let roamAction = "wifi";
  const btnBug = document.getElementById("btnToggleBug");

  function renderRoam() {
    const pipe = document.getElementById("ddRoamPipe");
    const st = document.getElementById("ddRoamStatus");
    document.querySelectorAll("[data-dd-act]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ddAct === roamAction && roamAction !== "forge");
    });

    if (roamAction === "wifi") {
      renderPipe(pipe, [
        { kicker: "Incoming Packet", title: "Alice · Home Wi-Fi", body: "Outer IP: 198.51.100.10:51820 (valid signature)", cls: "is-ok" },
        { kicker: "Bob's Check Order", title: roamBug ? "BUGGY: Update → Verify" : "SAFE: Verify → Update", body: "Signature valid; counter fresh.", cls: roamBug ? "is-warn" : "is-ok" },
        { kicker: "Bob's peer.Endpoint", title: "198.51.100.10:51820", body: "Bob replies straight to Alice's Home Wi-Fi.", cls: "is-ok" }
      ]);
      st.className = "status is-ok";
      st.textContent = "Session healthy on Home Wi-Fi. Now click '2. Alice walks onto 5G' to test roaming.";
    } else if (roamAction === "roam") {
      renderPipe(pipe, [
        { kicker: "Incoming Packet", title: "Alice · 5G Cellular", body: "New outer IP: 203.0.113.77:41234 (valid signature)", cls: "is-ok" },
        { kicker: "Bob's Check Order", title: "Crypto + Replay PASS", body: "Bob proves Alice really sent this postcard from 5G.", cls: "is-ok" },
        { kicker: "Bob's peer.Endpoint", title: "203.0.113.77:41234", body: "Updated silently! Alice's SSH session never disconnects.", cls: "is-ok" }
      ]);
      st.className = "status is-ok";
      st.textContent = "ROAMED CLEANLY: Bob verified Alice's key first, then updated peer.Endpoint to 5G. Zero SSH drop.";
    } else if (roamBug) {
      renderPipe(pipe, [
        { kicker: "Incoming Packet", title: "Attacker (198.51.100.250)", body: "Forged garbage UDP packet pretending to be Alice.", cls: "is-bad" },
        { kicker: "Bob's Check Order", title: "BUGGY: Updated BEFORE Verify!", body: "peer.Endpoint = fromIP ran before aeadOpen() rejected the tag!", cls: "is-bad" },
        { kicker: "Bob's peer.Endpoint", title: "198.51.100.250 (HIJACKED!)", body: "Bob now sends all of Alice's replies to the attacker (DoS!).", cls: "is-bad" }
      ]);
      st.className = "status is-bad";
      st.textContent = "HIJACKED! Moving peer.Endpoint = fromIP just ONE line above verification lets any stranger blackhole Alice.";
    } else {
      renderPipe(pipe, [
        { kicker: "Incoming Packet", title: "Attacker (198.51.100.250)", body: "Forged garbage UDP packet pretending to be Alice.", cls: "is-warn" },
        { kicker: "Bob's Check Order", title: "SAFE: Poly1305 FAIL", body: "Invalid cryptographic tag -> dropped BEFORE endpoint update.", cls: "is-ok" },
        { kicker: "Bob's peer.Endpoint", title: "203.0.113.77 (SAFE!)", body: "Bob ignores the attacker (0 bytes back) and stays locked on Alice.", cls: "is-ok" }
      ]);
      st.className = "status is-ok";
      st.textContent = "BLOCKED SAFELY: Toggle 'Code: Safe' to BUGGY and click the attacker button again to see the 1-line trap.";
    }
  }

  btnBug.addEventListener("click", () => {
    roamBug = !roamBug;
    btnBug.textContent = roamBug ? "Code: BUGGY (Update BEFORE Verify!)" : "Code: Safe (Verify → Update)";
    btnBug.classList.toggle("btn-danger", roamBug);
    renderRoam();
  });
  document.querySelectorAll("[data-dd-act]").forEach((b) => {
    b.addEventListener("click", () => {
      roamAction = b.dataset.ddAct;
      renderRoam();
    });
  });
  renderRoam();

  // --- Chapter 4 (Lab 03): Interactive Scaling Wall Slider ---
  const wallSlider = document.getElementById("ddWallSlider");
  function renderWall(n) {
    const stanzas = n * (n - 1);
    const revoke = n - 1;
    const stuck = Math.max(0, ((n - 1) * (n - 2)) / 2);
    document.getElementById("ddWallLabel").textContent = `${n} devices`;
    document.getElementById("ddWallVal").textContent = String(n);
    document.getElementById("ddWallStanzas").textContent = stanzas.toLocaleString();
    document.getElementById("ddWallRevoke").textContent = revoke.toLocaleString();
    document.getElementById("ddWallStuck").textContent = stuck.toLocaleString();

    const previewPeers = Math.min(n - 1, 3);
    let conf = `[Interface]  # laptop-1 (1 of ${n} files you must edit by hand)\nAddress = 10.0.0.2/32\nPrivateKey = D76THyGP...\n\n[Peer]  # vps-hub (only device with a public IP)\nPublicKey = Irg+uOjf...\nAllowedIPs = 10.0.0.1/32\nEndpoint = 203.0.113.10:51820\n`;
    for (let i = 2; i <= previewPeers; i++) {
      conf += `\n[Peer]  # laptop-${i} (behind home/5G NAT)\nPublicKey = k${i}x9PqR...\nAllowedIPs = 10.0.0.${i + 1}/32\n# Endpoint = ??? (no public IP -> NAT-to-NAT deadlock!)\n`;
    }
    if (n - 1 > previewPeers) {
      conf += `\n# ... plus ${n - 1 - previewPeers} more [Peer] blocks on THIS laptop alone (${stanzas.toLocaleString()} blocks across all ${n} machines!)`;
    }
    document.getElementById("ddWgConf").textContent = conf;
  }
  wallSlider.addEventListener("input", () => renderWall(Number(wallSlider.value)));
  renderWall(20);

  // --- Chapter 5 (Lab 04): Control Plane vs Data Plane ---
  function randKey() {
    const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let s = "";
    for (let i = 0; i < 8; i++) s += c[Math.floor(Math.random() * c.length)];
    return s;
  }
  const extra = ["prod-api", "office-nas", "ci-runner", "staging-db"];
  const cp = {
    rev: 2,
    next: 3,
    outage: false,
    nodes: [
      { name: "alice-laptop", mkey: "mkey:8a1f", ip: "100.64.0.1", key: "dEDjb3xD" },
      { name: "bob-phone", mkey: "mkey:3c9e", ip: "100.64.0.2", key: "iQCjBtgl" }
    ]
  };
  const btnOutage = document.getElementById("ddCpOutage");

  function renderCp(msg, cls = "is-ok") {
    document.getElementById("ddCpRev").textContent = `NetMap Revision ${cp.rev}`;
    const cCard = document.getElementById("ddPlaneControl");
    const cPill = document.getElementById("ddControlPill");
    const cDesc = document.getElementById("ddControlDesc");
    if (cp.outage) {
      cCard.className = "plane-card is-bad";
      cPill.textContent = "OFFLINE (5 MIN)";
      cDesc.textContent = "New devices and key updates wait until Phonebook returns.";
      btnOutage.textContent = "Bring Phonebook Back Online";
    } else {
      cCard.className = "plane-card is-ok";
      cPill.textContent = "ONLINE";
      cDesc.textContent = "Pushes NetMap updates automatically. Never receives private keys.";
      btnOutage.textContent = "Kill Phonebook (5 min outage)";
    }

    document.getElementById("ddCpBody").innerHTML = cp.nodes
      .map((n) => `<tr><td><strong>${n.name}</strong></td><td><code>${n.mkey}</code></td><td><code>${n.ip}</code></td><td><code>${n.key}…</code></td></tr>`)
      .join("");
    const el = document.getElementById("ddCpStatus");
    el.className = `status ${cls}`;
    el.textContent = msg;
  }

  document.getElementById("ddCpAdd").addEventListener("click", () => {
    if (cp.outage) return renderCp("Phonebook is offline - cannot register new hires until it returns, while existing calls keep working!", "is-warn");
    const name = extra[(cp.next - 3) % extra.length];
    const ip = `100.64.0.${cp.next++}`;
    cp.nodes.push({ name, mkey: `mkey:${randKey().slice(0, 4).toLowerCase()}`, ip, key: randKey() });
    cp.rev++;
    renderCp(`Added ${name} (${ip}) in O(1): NetMap rev ${cp.rev} pushed automatically to all ${cp.nodes.length} devices.`);
  });
  document.getElementById("ddCpRot").addEventListener("click", () => {
    if (cp.outage) return renderCp("Phonebook is offline - key rotation queues until it returns.", "is-warn");
    cp.nodes[1].key = randKey();
    cp.rev++;
    renderCp(`Rotated bob-phone NodeKey to ${cp.nodes[1].key}… - notice his Passport (mkey:3c9e) and IP (100.64.0.2) stayed identical!`);
  });
  btnOutage.addEventListener("click", () => {
    cp.outage = !cp.outage;
    renderCp(
      cp.outage
        ? "PHONEBOOK OFFLINE: Notice the Data Plane stays green! Alice ↔ Bob keep talking directly over WireGuard."
        : "Phonebook back online - NetMap updates resumed cleanly.",
      cp.outage ? "is-warn" : "is-ok"
    );
  });
  document.getElementById("ddCpRevoke").addEventListener("click", () => {
    if (cp.outage) return renderCp("Phonebook is offline - bring it online to push revocations.", "is-warn");
    if (cp.nodes.length <= 2) return renderCp("Add a new hire first before testing revocation.", "is-warn");
    const r = cp.nodes.pop();
    cp.rev++;
    renderCp(`Revoked ${r.name} (${r.ip}) across the whole fleet in 1 click (NetMap rev ${cp.rev}).`, "is-warn");
  });
  renderCp("Central phonebook distributes locks & IPs; private keys never leave your device.");

  // --- Chapter 6 (Lab 05): Visual NAT Receptionists & Birthday Paradox ---
  const natScenes = {
    "easy-easy": {
      desks: [
        { cls: "is-ok", title: "Alice's Receptionist (Easy / EIM)", pill: "PORT 52863 FIXED", body: "STUN saw 52863. Knocking Bob writes a sticky note for Bob's port 61654." },
        { cls: "is-ok", title: "Bob's Receptionist (Easy / EIM)", pill: "PORT 61654 FIXED", body: "STUN saw 61654. Knocking Alice walks straight through Alice's sticky note!" }
      ],
      label: "Direct punch success (Easy ↔ Easy)",
      pct: "100%",
      width: "100%",
      cls: "is-ok",
      status: "DIRECT TUNNEL OPEN (2 packets): Both routers reused their STUN ports, so simultaneous knocking opened both doors."
    },
    "easy-hard-naive": {
      desks: [
        { cls: "is-warn", title: "Alice's Receptionist (Easy / EIM)", pill: "EXPECTS BOB :34563", body: "Alice wrote a sticky note expecting Bob on STUN port 34563." },
        { cls: "is-bad", title: "Bob's Receptionist (Strict / EDM)", pill: "ROLLED NEW :51904", body: "Strict router changed Bob's port from 34563 -> 51904! Alice drops it." }
      ],
      label: "1-to-1 collision chance against 64,511 random ports",
      pct: "0.0015%",
      width: "2%",
      cls: "is-bad",
      status: "1-TO-1 KNOCK FAILED: Bob's strict router rolled a random port that didn't match Alice's single sticky note. Click #3!"
    },
    "easy-hard-bday": {
      desks: [
        { cls: "is-ok", title: "Alice's Receptionist (Easy / EIM)", pill: "512 STICKY NOTES OPEN", body: "Alice sprays 512 tiny probes to random ports on Bob's IP -> opens 512 doors on her router." },
        { cls: "is-ok", title: "Bob's Receptionist (Strict / EDM)", pill: "HIT ON PORT 41892!", body: "Bob sends from 512 local sockets toward Alice's 1 fixed port -> probe #147 collides with door #41892!" }
      ],
      label: "Birthday Paradox hit chance (512 × 512 = 262,144 pairs)",
      pct: "98.3%",
      width: "98.3%",
      cls: "is-ok",
      status: "BIRTHDAY PARADOX HIT (98.3%): Just like 23 people sharing a birthday, 512 sticky notes vs 512 random ports almost always collide!"
    },
    "hard-hard": {
      desks: [
        { cls: "is-bad", title: "Alice's Receptionist (Strict / EDM)", pill: "PORT CHANGES EVERY CALL", body: "No fixed external port for Bob to aim his spray at." },
        { cls: "is-bad", title: "Bob's Receptionist (Strict / EDM)", pill: "PORT CHANGES EVERY CALL", body: "No fixed external port for Alice to aim her spray at either." }
      ],
      label: "Direct UDP hole punch chance (Strict ↔ Strict)",
      pct: "0% -> DERP",
      width: "0%",
      cls: "is-warn",
      status: "HANDS OFF TO BLIND POST OFFICE (DERP): When both routers randomize ports, MagicSock uses encrypted DERP on port 443."
    }
  };

  function runNatScene(key) {
    const s = natScenes[key];
    document.querySelectorAll("[data-nat-scene]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.natScene === key && key !== "hard-hard");
    });
    document.getElementById("ddNatDesks").innerHTML = s.desks
      .map(
        (d) => `
      <div class="plane-card ${d.cls}">
        <div class="plane-head"><span>${d.title}</span><span class="plane-pill">${d.pill}</span></div>
        <span style="font-size:13px;color:var(--muted)">${d.body}</span>
      </div>`
      )
      .join("");
    document.getElementById("ddNatProbLabel").textContent = s.label;
    document.getElementById("ddNatProbPct").textContent = s.pct;
    document.getElementById("ddNatProbFill").style.width = s.width;
    const st = document.getElementById("ddNatStatus");
    st.className = `status ${s.cls}`;
    st.textContent = s.status;
  }
  document.querySelectorAll("[data-nat-scene]").forEach((b) => {
    b.addEventListener("click", () => runNatScene(b.dataset.natScene));
  });
  runNatScene("easy-hard-bday");

  // --- Chapter 7 (Lab 06): Visual Live SSH Session ---
  const msSteps = [
    {
      arc: "#b45309", arcW: "3", dir: "#d4d4d8", dirW: "2",
      lbl: "Relaying sealed envelopes over port 443", lblColor: "#b45309",
      pathText: "DERP (TCP 443)", pathCls: "is-warn", lat: "42 ms",
      statusCls: "is-ok",
      status: "0ms INSTANT START: MagicSock sends packet #1 via the Blind Post Office (DERP) immediately while scouting for a direct path."
    },
    {
      arc: "#d4d4d8", arcW: "1.8", dir: "#0f766e", dirW: "3.5",
      lbl: "Direct encrypted WireGuard shortcut active!", lblColor: "#0f766e",
      pathText: "Direct UDP", pathCls: "is-ok", lat: "11 ms",
      statusCls: "is-ok",
      status: "UPGRADED LIVE: Background Disco probes punched a direct UDP path. Latency dropped 42ms -> 11ms with zero SSH interruption."
    },
    {
      arc: "#b45309", arcW: "3", dir: "#be123c", dirW: "2",
      lbl: "Direct path broke -> instant fallback to port 443", lblColor: "#b45309",
      pathText: "DERP Fallback", pathCls: "is-warn", lat: "42 ms",
      statusCls: "is-warn",
      status: "ZERO DROP FALLBACK: Office router rebooted and wiped sticky notes, so MagicSock flipped straight back to DERP without killing SSH."
    }
  ];

  function runMsStep(idx) {
    const s = msSteps[idx];
    document.querySelectorAll("[data-ms-step]").forEach((b) => {
      b.classList.toggle("btn-primary", Number(b.dataset.msStep) === idx && idx !== 2);
    });
    const arc = document.getElementById("ddMsArc");
    const dir = document.getElementById("ddMsDir");
    const lbl = document.getElementById("ddMsRouteLbl");
    arc.setAttribute("stroke", s.arc);
    arc.setAttribute("stroke-width", s.arcW);
    dir.setAttribute("stroke", s.dir);
    dir.setAttribute("stroke-width", s.dirW);
    lbl.textContent = s.lbl;
    lbl.setAttribute("fill", s.lblColor);

    const hp = document.getElementById("ddHudPath");
    hp.className = `hud-stat ${s.pathCls}`;
    hp.querySelector("strong").textContent = s.pathText;
    document.getElementById("ddHudLat").querySelector("strong").textContent = s.lat;
    const st = document.getElementById("ddMsStatus");
    st.className = `status ${s.statusCls}`;
    st.textContent = s.status;
  }
  document.querySelectorAll("[data-ms-step]").forEach((b) => {
    b.addEventListener("click", () => runMsStep(Number(b.dataset.msStep)));
  });
  runMsStep(0);

  // --- Chapter 8 (Lab 07): Visual Safeguards Explorer ---
  const tnCode = document.getElementById("ddTnCode");
  document.querySelectorAll("[data-dd-tn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.ddTn;
      document.querySelectorAll("[data-dd-tn]").forEach((b) => b.classList.toggle("is-active", b === btn));
      document.getElementById("ddTnAcl").style.display = t === "acl" ? "grid" : "none";
      document.getElementById("ddTnRoute").style.display = t === "route" ? "grid" : "none";
      document.getElementById("ddTnLock").style.display = t === "lock" ? "grid" : "none";
      tnCode.textContent =
        t === "acl"
          ? "// Enforced at RECEIVER after WireGuard decryption\nif !packetFilter.Allow(verifiedSrcIP, pkt.DstPort) { return DROP }"
          : t === "route"
          ? "ip   := magicDNS.Resolve(query)  // 100.100.100.100\npeer := longestPrefixMatch(ip)   // /32 > /24 subnet > /0 exit"
          : "if !ed25519.Verify(authorityPub, peer.NodeKey, peer.Sig) {\n  return REJECT_ROGUE_PEER\n}";
    });
  });

  const aclCases = {
    "eng-pg": {
      steps: [
        { kicker: "1. WireGuard Identity", title: "Verified: eng-laptop", body: "Cryptographic key proves sender is in group:eng.", cls: "is-ok" },
        { kicker: "2. prod-db's Door Bouncer", title: "Port TCP :5432", body: "Local PacketFilter allows group:eng on Postgres :5432.", cls: "is-ok" },
        { kicker: "3. Verdict", title: "ALLOWED", body: "Traffic enters prod-db directly - zero central firewall.", cls: "is-ok" }
      ],
      cls: "is-ok",
      msg: "ALLOWED at prod-db's door: eng-laptop -> Postgres TCP :5432."
    },
    "eng-ssh": {
      steps: [
        { kicker: "1. WireGuard Identity", title: "Verified: eng-laptop", body: "Sender is legitimately eng-laptop.", cls: "is-ok" },
        { kicker: "2. prod-db's Door Bouncer", title: "Port TCP :22 (SSH)", body: "Policy only permits :5432, NOT SSH port :22.", cls: "is-bad" },
        { kicker: "3. Verdict", title: "DROPPED AT DOOR", body: "prod-db drops TCP :22 locally before sshd sees it.", cls: "is-bad" }
      ],
      cls: "is-bad",
      msg: "DENIED at prod-db's door: Engineers can query Postgres :5432 but cannot SSH (:22) into the box."
    },
    "intern-pg": {
      steps: [
        { kicker: "1. WireGuard Identity", title: "Verified: intern-laptop", body: "Key belongs to intern-laptop (not in group:eng).", cls: "is-warn" },
        { kicker: "2. prod-db's Door Bouncer", title: "Port TCP :5432", body: "Deny-by-default: no rule permits intern-laptop.", cls: "is-bad" },
        { kicker: "3. Verdict", title: "DROPPED AT DOOR", body: "Blocked locally at prod-db with zero load on Tailscale.", cls: "is-bad" }
      ],
      cls: "is-bad",
      msg: "DENIED at prod-db's door: Deny-by-default blocks intern-laptop from production."
    }
  };
  function runAcl(key) {
    const c = aclCases[key];
    document.querySelectorAll("[data-acl-case]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.aclCase === key && key !== "intern-pg");
    });
    renderPipe(document.getElementById("ddAclPipe"), c.steps);
    const el = document.getElementById("ddAclRes");
    el.className = `status ${c.cls}`;
    el.textContent = c.msg;
  }
  document.querySelectorAll("[data-acl-case]").forEach((b) => {
    b.addEventListener("click", () => runAcl(b.dataset.aclCase));
  });
  runAcl("eng-pg");

  const routeCases = {
    "prod-db": {
      steps: [
        { kicker: "1. MagicDNS (Contacts)", title: "prod-db → 100.64.0.50", body: "Resolved locally on 100.100.100.100.", cls: "is-ok" },
        { kicker: "2. AllowedIPs Table", title: "Matches 100.64.0.50/32", body: "Exact /32 match for prod-db.", cls: "is-ok" },
        { kicker: "3. Tunnel Path", title: "Direct Peer Tunnel", body: "Encrypted straight to prod-db.", cls: "is-ok" }
      ],
      cls: "is-ok",
      msg: "DIRECT PEER: MagicDNS turned 'prod-db' into 100.64.0.50 locally."
    },
    "192.168.10.42": {
      steps: [
        { kicker: "1. Destination", title: "192.168.10.42 (Printer)", body: "Legacy office printer cannot install Tailscale.", cls: "is-ok" },
        { kicker: "2. AllowedIPs Table", title: "Matches 192.168.10.0/24", body: "Advertised by office-gw Subnet Router.", cls: "is-ok" },
        { kicker: "3. Tunnel Path", title: "Office Bridge (office-gw)", body: "Encrypted to office-gw, then forwarded onto office LAN.", cls: "is-ok" }
      ],
      cls: "is-ok",
      msg: "SUBNET ROUTER: Reached legacy office LAN via one extra /24 row in AllowedIPs."
    },
    "1.1.1.1": {
      steps: [
        { kicker: "1. Destination", title: "1.1.1.1 (Public Web)", body: "Normal website browsing from hotel Wi-Fi.", cls: "is-warn" },
        { kicker: "2. AllowedIPs Table", title: "Matches 0.0.0.0/0", body: "Catch-all route advertised by home-exit.", cls: "is-warn" },
        { kicker: "3. Tunnel Path", title: "Home Exit Node", body: "All web traffic exits safely through your home fiber.", cls: "is-ok" }
      ],
      cls: "is-ok",
      msg: "EXIT NODE: Full-tunnel privacy on demand via one 0.0.0.0/0 row in AllowedIPs."
    }
  };
  function runRoute(key) {
    const c = routeCases[key];
    document.querySelectorAll("[data-dd-rq]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ddRq === key);
    });
    renderPipe(document.getElementById("ddRoutePipe"), c.steps);
    const el = document.getElementById("ddRouteRes");
    el.className = `status ${c.cls}`;
    el.textContent = c.msg;
  }
  document.querySelectorAll("[data-dd-rq]").forEach((b) => {
    b.addEventListener("click", () => runRoute(b.dataset.ddRq));
  });
  runRoute("prod-db");

  function runLock(ok) {
    renderPipe(
      document.getElementById("ddLockPipe"),
      ok
        ? [
            { kicker: "1. Phonebook Pushes", title: "Peer: prod-db", body: "NetMap includes prod-db's NodeKey + your Ed25519 signature.", cls: "is-ok" },
            { kicker: "2. Alice Checks Wax Seal", title: "ed25519.Verify() = VALID", body: "Signature matches your trusted signing device.", cls: "is-ok" },
            { kicker: "3. WireGuard Verdict", title: "ADMITTED", body: "prod-db is added to WireGuard and traffic flows.", cls: "is-ok" }
          ]
        : [
            { kicker: "1. Hacked Phonebook", title: "Injects rogue-attacker", body: "Compromised Coord tries sneaking attacker's NodeKey into NetMap.", cls: "is-warn" },
            { kicker: "2. Alice Checks Wax Seal", title: "SIGNATURE MISSING!", body: "Coord has NO access to your private Ed25519 signing key.", cls: "is-bad" },
            { kicker: "3. WireGuard Verdict", title: "REJECTED", body: "Alice refuses rogue-attacker before it ever enters WireGuard.", cls: "is-bad" }
          ]
    );
    const el = document.getElementById("ddLockRes");
    el.className = `status ${ok ? "is-ok" : "is-bad"}`;
    el.textContent = ok
      ? "VERIFIED: Cryptographic wax seal matches your trusted signing node."
      : "BLOCKED BY TAILNET LOCK: Even a fully compromised Coordination Server cannot sneak a rogue peer in.";
  }
  document.getElementById("ddBtnLockOk").addEventListener("click", () => runLock(true));
  document.getElementById("ddBtnLockBad").addEventListener("click", () => runLock(false));
  runLock(false);
})();
