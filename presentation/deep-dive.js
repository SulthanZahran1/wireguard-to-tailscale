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

  // --- Chapter 1: CIDR ---
  const cidrRules = [
    { prefix: "10.20.1.5/32", base: "10.20.1.5", bits: 32, count: "1", owner: "alice-laptop" },
    { prefix: "10.20.0.0/16", base: "10.20.0.0", bits: 16, count: "65,536", owner: "office-gw" },
    { prefix: "0.0.0.0/0", base: "0.0.0.0", bits: 0, count: "4,294,967,296", owner: "exit-node" }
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
          <td>${r.bits} / 32</td>
          <td>${r.count}</td>
          <td>${win ? `Winner (${r.owner})` : r.ok ? "Matches (less specific)" : "No match"}</td>
        </tr>`;
      })
      .join("");
    cidrStatus.className = "status is-ok";
    cidrStatus.textContent = `Longest Prefix Match: ${cidrInput.value.trim()} routes to ${best.owner} via ${best.prefix}.`;
  }
  cidrInput.addEventListener("input", evalCidr);
  document.querySelectorAll("[data-dd-cidr]").forEach((b) => {
    b.addEventListener("click", () => {
      cidrInput.value = b.dataset.ddCidr;
      evalCidr();
    });
  });
  evalCidr();

  // --- Chapter 2: Cryptokey ---
  const ckPeers = [
    { id: "alice", name: "alice", prefix: "10.0.0.2/32", base: "10.0.0.2", bits: 32 },
    { id: "mallory", name: "mallory", prefix: "10.0.0.0/24", base: "10.0.0.0", bits: 24 },
    { id: "exit", name: "exit-node", prefix: "0.0.0.0/0", base: "0.0.0.0", bits: 0 }
  ];
  function ckLpm(ipStr) {
    const ipInt = parseIPv4(ipStr);
    let best = null;
    for (const p of ckPeers) {
      if (matchPrefix(ipInt, parseIPv4(p.base), p.bits) && (!best || p.bits > best.bits)) best = p;
    }
    return best;
  }
  function markCkRow(id, cls) {
    document.querySelectorAll("#ddCkRows tr").forEach((tr) => {
      tr.classList.remove("is-ok", "is-bad", "is-match");
      if (tr.dataset.peer === id) tr.classList.add(cls);
    });
  }
  function runCkIn() {
    const auth = document.getElementById("ddCkAuth").value;
    const src = document.getElementById("ddCkSrc").value;
    const owner = ckLpm(src);
    const res = document.getElementById("ddCkRes");
    if (owner.id === auth) {
      markCkRow(owner.id, "is-ok");
      res.className = "status is-ok";
      res.textContent = `ACCEPT: Decrypted as ${auth}, and LPM(${src}) belongs to ${owner.name} (${owner.prefix}).`;
    } else {
      markCkRow(owner.id, "is-bad");
      res.className = "status is-bad";
      res.textContent = `DROP (Spoof Blocked): Decrypted as ${auth}, but LPM(${src}) belongs to ${owner.name} (${owner.prefix}).`;
    }
  }
  function runCkOut() {
    const dst = document.getElementById("ddCkDst").value;
    const owner = ckLpm(dst);
    markCkRow(owner.id, "is-match");
    const res = document.getElementById("ddCkRes");
    res.className = "status is-ok";
    res.textContent = `ENCRYPT & SEND: Outbound ${dst} matched ${owner.prefix} -> encrypted to ${owner.name}'s public key.`;
  }
  document.querySelectorAll("[data-dd-ck]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.ddCk;
      document.querySelectorAll("[data-dd-ck]").forEach((b) => b.classList.toggle("is-active", b === btn));
      document.getElementById("ddCkInCtrl").style.display = mode === "inbound" ? "flex" : "none";
      document.getElementById("ddCkOutCtrl").style.display = mode === "outbound" ? "flex" : "none";
      document.getElementById("ddCkCode").textContent =
        mode === "inbound"
          ? "func onInbound(authKey, pkt) {\n  owner := longestPrefixMatch(pkt.Src)\n  if owner != authKey { return DROP } // anti-spoof\n  deliver(pkt)\n}"
          : "func onOutbound(pkt) {\n  peer := longestPrefixMatch(pkt.Dst)\n  sendUDP(peer.Endpoint, encrypt(peer.PubKey, pkt))\n}";
      if (mode === "inbound") runCkIn();
      else runCkOut();
    });
  });
  document.getElementById("ddBtnCkIn").addEventListener("click", runCkIn);
  document.getElementById("ddBtnCkOut").addEventListener("click", runCkOut);
  runCkIn();

  // --- Chapter 3: Replay Bitmap & Lab 02 Sandbox ---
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
        replayStatus.textContent = `SILENT DROP on #${c}: bit is already 1 (duplicate replay blocked).`;
      } else {
        const ooo = c < maxSeen;
        seen.add(c);
        if (c > maxSeen) maxSeen = c;
        replayStatus.className = "status is-ok";
        replayStatus.textContent = ooo
          ? `ACCEPTED #${c} (out of order behind #${maxSeen}, bit 0 → 1).`
          : `ACCEPTED #${c} (new highest counter, bit 0 → 1).`;
      }
      renderBitmap();
    });
  });
  document.getElementById("btnReplayReset").addEventListener("click", () => {
    seen.clear();
    maxSeen = -1;
    replayStatus.className = "status";
    replayStatus.textContent = "Window reset. Try #0 → #2 → #1, then Replay #0.";
    renderBitmap();
  });
  renderBitmap();

  const ddSt = { active: false, counter: 0, bugMode: false, ep: "198.51.100.10:51820", lines: [] };
  const btnBug = document.getElementById("btnToggleBug");
  btnBug.addEventListener("click", () => {
    ddSt.bugMode = !ddSt.bugMode;
    btnBug.textContent = ddSt.bugMode ? "Mode: BUGGY (roam BEFORE verify!)" : "Mode: Safe (verify first)";
    btnBug.classList.toggle("btn-danger", ddSt.bugMode);
  });
  document.querySelectorAll("[data-dd-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const a = btn.dataset.ddAct;
      if (a === "handshake") {
        ddSt.active = true;
        ddSt.counter = 0;
        ddSt.ep = "198.51.100.10:51820";
        ddSt.lines = [
          "1) Alice -> Bob: HandshakeInit (eph=jZ7o77AQ, staticPub=ENCRYPTED, ts=TAI64N)",
          "2) Bob -> Alice: HandshakeResp (1-RTT complete! ChaCha20-Poly1305 ready)"
        ];
      } else if (!ddSt.active) {
        ddSt.lines.push("SILENT DROP: Run handshake first.");
      } else if (a === "send") {
        ddSt.lines.push(`TX counter=${ddSt.counter++} from ${ddSt.ep} -> AEAD OK`);
      } else if (a === "replay") {
        ddSt.lines.push("REPLAY counter=0 -> bitmap already set -> SILENT DROP (0 bytes)");
      } else if (a === "roam") {
        ddSt.ep = "203.0.113.77:41234";
        ddSt.lines.push(`ROAM counter=${ddSt.counter++} from 203.0.113.77 -> AEAD OK -> endpoint updated!`);
      } else if (a === "forge") {
        if (ddSt.bugMode) {
          ddSt.ep = "198.51.100.250:9999 (HIJACKED!)";
          ddSt.lines.push("BUG: peer.Endpoint overwritten BEFORE aeadOpen! Bob now sends Alice's traffic to the attacker.");
        } else {
          ddSt.lines.push("ATTACKER 198.51.100.250 tampered tag -> Poly1305 FAIL -> SILENT DROP (endpoint safe)");
        }
      }
      document.getElementById("ddLog").textContent = ddSt.lines.slice(-6).join("\n");
      document.getElementById("ddEndpoint").textContent = `Bob's endpoint for Alice: ${ddSt.ep}`;
    });
  });

  // --- Chapter 4: Raw wg0.conf Viewer ---
  const wgConfs = {
    laptop: `[Interface]
# Node: laptop (behind Home NAT)
Address = 10.0.0.2/32
PrivateKey = D76THyGP...
ListenPort = 51820

[Peer] # vps-hub
PublicKey = Irg+uOjf...
AllowedIPs = 10.0.0.1/32
Endpoint = 203.0.113.10:51820   # reachable public VPS

[Peer] # phone
PublicKey = gm+kgQUj...
AllowedIPs = 10.0.0.3/32
# Endpoint = ??? (behind 5G CGNAT — cannot initiate!)

[Peer] # home-nas
PublicKey = 9zBREsFJ...
AllowedIPs = 10.0.0.4/32
# Endpoint = ??? (behind NAT — stalemate!)`,
    vps: `[Interface]
# Node: vps-hub (static public IP)
Address = 10.0.0.1/32
PrivateKey = k9mQx11A...
ListenPort = 51820

[Peer] # laptop
PublicKey = 4cV2pL9z...
AllowedIPs = 10.0.0.2/32
# Must wait for laptop to dial in first

[Peer] # phone
PublicKey = gm+kgQUj...
AllowedIPs = 10.0.0.3/32
# Must wait for phone to dial in first

[Peer] # home-nas
PublicKey = 9zBREsFJ...
AllowedIPs = 10.0.0.4/32
# Every time you add a 21st machine, you must edit ALL 20 configs!`
  };
  function showWgConf(which) {
    document.getElementById("ddWgConf").textContent = wgConfs[which];
    document.querySelectorAll("[data-wg-node]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.wgNode === which);
    });
  }
  document.querySelectorAll("[data-wg-node]").forEach((b) => {
    b.addEventListener("click", () => showWgConf(b.dataset.wgNode));
  });
  showWgConf("laptop");

  // --- Chapter 5: Control Plane ---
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
    nodes: [
      { name: "alice-laptop", ip: "100.64.0.1", key: "dEDjb3xD" },
      { name: "bob-phone", ip: "100.64.0.2", key: "iQCjBtgl" }
    ]
  };
  function renderCp(msg, cls = "is-ok") {
    document.getElementById("ddCpRev").textContent = `NetMap Revision ${cp.rev}`;
    document.getElementById("ddCpBody").innerHTML = cp.nodes
      .map((n) => `<tr><td><strong>${n.name}</strong></td><td><code>${n.ip}</code></td><td><code>${n.key}…</code></td><td style="color:var(--muted)">Never uploaded</td></tr>`)
      .join("");
    const el = document.getElementById("ddCpStatus");
    el.className = `status ${cls}`;
    el.textContent = msg;
  }
  document.getElementById("ddCpAdd").addEventListener("click", () => {
    const name = extra[(cp.next - 3) % extra.length];
    const ip = `100.64.0.${cp.next++}`;
    cp.nodes.push({ name, ip, key: randKey() });
    cp.rev++;
    renderCp(`Added ${name} (${ip}). NetMap rev ${cp.rev} pushed to all ${cp.nodes.length} nodes.`);
  });
  document.getElementById("ddCpRot").addEventListener("click", () => {
    cp.nodes[1].key = randKey();
    cp.rev++;
    renderCp(`Rotated bob-phone NodeKey to ${cp.nodes[1].key}… while keeping MachineKey and ${cp.nodes[1].ip}.`);
  });
  document.getElementById("ddCpRevoke").addEventListener("click", () => {
    if (cp.nodes.length <= 2) return renderCp("Add a node first before testing revocation.", "is-warn");
    const r = cp.nodes.pop();
    cp.rev++;
    renderCp(`Revoked ${r.name} (${r.ip}). Removed from every remaining peer on NetMap rev ${cp.rev}.`, "is-warn");
  });
  renderCp("O(1) control updates — private keys never leave the device.");

  // --- Chapter 6: NAT Port Grid ---
  const grid = document.getElementById("ddPortGrid");
  const CELLS = 192;
  function clearGrid() {
    grid.innerHTML = Array.from({ length: CELLS }, () => `<div class="port-cell"></div>`).join("");
  }
  clearGrid();

  document.getElementById("ddBtnPunch").addEventListener("click", () => {
    clearGrid();
    const a = document.getElementById("ddNatA").value;
    const b = document.getElementById("ddNatB").value;
    const st = document.getElementById("ddNatStatus");
    if (a === "EIM" && b === "EIM") {
      grid.children[42].classList.add("is-hit");
      st.className = "status is-ok";
      st.textContent = "DIRECT UDP SUCCEEDED (2 packets): Both Easy NATs kept their STUN ports.";
    } else if (a === "EDM" && b === "EDM") {
      grid.children[28].classList.add("is-easy");
      grid.children[139].classList.add("is-hard");
      st.className = "status is-bad";
      st.textContent = "STALEMATE (Hard ↔ Hard): Both routers changed ports per destination -> falls back to DERP.";
    } else {
      grid.children[42].classList.add("is-easy");
      grid.children[155].classList.add("is-hard");
      st.className = "status is-bad";
      st.textContent = "NAIVE 1-TO-1 FAILED (Easy ↔ Hard): Hard NAT picked a new external port. Try step 2!";
    }
  });

  document.getElementById("ddBtnBday").addEventListener("click", () => {
    clearGrid();
    const a = document.getElementById("ddNatA").value;
    const b = document.getElementById("ddNatB").value;
    const st = document.getElementById("ddNatStatus");
    if (a === "EDM" && b === "EDM") {
      st.className = "status is-warn";
      st.textContent = "Hard ↔ Hard has no fixed target port — MagicSock uses DERP.";
      return;
    }
    const easy = new Set();
    while (easy.size < 36) easy.add(Math.floor(Math.random() * CELLS));
    easy.forEach((i) => grid.children[i].classList.add("is-easy"));
    let hit = -1, tries = 0;
    for (let i = 0; i < 42; i++) {
      tries++;
      const p = Math.floor(Math.random() * CELLS);
      if (easy.has(p)) {
        hit = p;
        grid.children[p].className = "port-cell is-hit";
        break;
      }
      grid.children[p].classList.add("is-hard");
    }
    if (hit >= 0) {
      st.className = "status is-ok";
      st.textContent = `BIRTHDAY HIT on port ${10000 + Math.floor(Math.random() * 50000)} after ~${tries * 12} Hard probes against 512 Easy pinholes!`;
    } else {
      st.className = "status is-warn";
      st.textContent = "Rare ~1.7% miss — click again to run another spray batch!";
    }
  });

  // --- Chapter 7: MagicSock ---
  const ms = { direct: false, d: 0, r: 0, seq: 1, logs: [] };
  function renderMs() {
    document.getElementById("ddMsCounts").textContent = `Active: ${ms.direct ? "DIRECT (UDP)" : "DERP (TCP/443)"} · Direct: ${ms.d} · DERP: ${ms.r}`;
    document.getElementById("ddMsLog").textContent = ms.logs.slice(-6).join("\n");
  }
  document.getElementById("ddMsSend").addEventListener("click", () => {
    const n = ms.seq++;
    if (ms.direct) { ms.d++; ms.logs.push(`Frame #${n} [wg-ciphertext] -> DIRECT UDP (DERP untouched)`); }
    else { ms.r++; ms.logs.push(`Frame #${n} [wg-ciphertext] -> DERP TCP/443 (NodeKey forward, zero stall)`); }
    renderMs();
  });
  document.getElementById("ddMsUp").addEventListener("click", () => {
    ms.direct = true;
    ms.logs.push("Disco CallMeMaybe -> simultaneous UDP Ping -> Pong -> UPGRADED to DIRECT UDP!");
    renderMs();
  });
  document.getElementById("ddMsBreak").addEventListener("click", () => {
    ms.direct = false;
    ms.logs.push("NAT rebooted -> Direct UDP failed -> instant fallback to DERP.");
    renderMs();
  });

  // --- Chapter 8: Tailnet Features ---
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

  function evalAcl() {
    const c = document.getElementById("ddAclCaller").value;
    const p = document.getElementById("ddAclPort").value;
    const el = document.getElementById("ddAclRes");
    if (c === "eng" && p === "5432") {
      el.className = "status is-ok";
      el.textContent = "ALLOWED at prod-db: verified WireGuard sender eng-laptop matches TCP:5432 PacketFilter.";
    } else {
      el.className = "status is-bad";
      el.textContent = `DENIED locally at prod-db: ${c === "eng" ? "eng-laptop" : "intern-laptop"} -> TCP:${p} blocked without any central firewall.`;
    }
  }
  document.getElementById("ddBtnAcl").addEventListener("click", evalAcl);
  evalAcl();

  const dnsQ = document.getElementById("ddDnsQ");
  const routeRes = document.getElementById("ddRouteRes");
  function evalRoute() {
    const q = dnsQ.value.trim().toLowerCase();
    if (q === "prod-db" || q === "100.64.0.50") {
      routeRes.className = "status is-ok";
      routeRes.textContent = "MagicDNS + Direct Peer: prod-db -> 100.64.0.50/32 -> direct WireGuard tunnel.";
    } else if (q.startsWith("192.168.10.")) {
      routeRes.className = "status is-ok";
      routeRes.textContent = `Subnet Router: ${q} matches 192.168.10.0/24 advertised by office-gw.`;
    } else {
      routeRes.className = "status is-warn";
      routeRes.textContent = `Exit Node: ${q || "1.1.1.1"} matches 0.0.0.0/0 -> full-tunnel egress via exit-sg.`;
    }
  }
  dnsQ.addEventListener("input", evalRoute);
  document.querySelectorAll("[data-dd-rq]").forEach((b) => {
    b.addEventListener("click", () => {
      dnsQ.value = b.dataset.ddRq;
      evalRoute();
    });
  });
  evalRoute();

  document.getElementById("ddBtnLockOk").addEventListener("click", () => {
    document.getElementById("ddLockLog").textContent = "Peer: prod-db (NodeKey=mAmST1+2…)\nSignature: ed25519.Verify(authorityPub) -> VALID -> Admitted.";
    const el = document.getElementById("ddLockRes");
    el.className = "status is-ok";
    el.textContent = "VERIFIED: Cryptographic signature matches your trusted Tailnet Lock signing key.";
  });
  document.getElementById("ddBtnLockBad").addEventListener("click", () => {
    document.getElementById("ddLockLog").textContent = "Peer: rogue-node (NodeKey=79EmOxtM…) pushed by compromised Coord!\nSignature: <missing> -> REJECTED.";
    const el = document.getElementById("ddLockRes");
    el.className = "status is-bad";
    el.textContent = "BLOCKED BY TAILNET LOCK: Even a compromised Coordination Server cannot silently inject a rogue peer.";
  });
})();
