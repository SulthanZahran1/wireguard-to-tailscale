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
  const btnPause = document.getElementById("btnPause");
  const overviewModal = document.getElementById("overviewModal");
  const overviewGrid = document.getElementById("overviewGrid");

  let current = 0;
  let paused = false;

  const speakerNotes = [
    {
      points: [
        "Open with the visual contrast: traditional VPNs force every packet to detour through one central server (bottleneck, higher latency).",
        "WireGuard creates fast direct encrypted tunnels, and Tailscale makes WireGuard work automatically across phones, laptops, and offices.",
        "Toggle Traditional VPN vs Direct Mesh live while introducing the talk."
      ],
      qa: "If someone asks 'Wait, isn't Tailscale still centralized?' - preview Slide 6: central phonebook, direct calls."
    },
    {
      points: [
        "Use everyday metaphors: an IP address is a street address, a sealed WireGuard packet is a private letter inside a public outer envelope.",
        "Your home Wi-Fi router is a building receptionist: it remembers every outbound letter you sent (port sticky note) and throws away unsolicited strangers at the door."
      ],
      qa: "Want to show the math behind /32 vs /16 or NAT tables? Click 'Try CIDR & NAT Lab' to jump into the blog."
    },
    {
      points: [
        "WireGuard ties every IP address to a single cryptographic key - one table handles both routing and security.",
        "Point to the red bouncing dot: even if Mallory is a valid device on the network, she cannot pretend to be Alice because Alice's specific IP belongs only to Alice's key."
      ],
      qa: "Engineers can try the full outbound/inbound table and Go rule in Chapter 2 of the deep-dive blog."
    },
    {
      points: [
        "Walk through the three beats: on Wi-Fi, switching seamlessly to 5G mid-call without reconnecting, and port scanners getting complete silence.",
        "Why UDP instead of TCP? Running TCP inside TCP causes retry storms on flaky Wi-Fi."
      ],
      qa: "All Noise_IK crypto details, sliding replay bitmap, and the 1-line roaming security bug are in Chapter 3 of the blog."
    },
    {
      points: [
        "Let the animated mesh grow from 4 → 12 → 24 → 40 devices so the room visually feels the quadratic config tangle.",
        "WireGuard isn't broken - it deliberately leaves key distribution, NAT traversal, and permissions to a higher layer."
      ],
      qa: "Chapter 4 of the blog shows an actual generated wg0.conf with missing NAT endpoints."
    },
    {
      points: [
        "The 'Central Phonebook, Direct Calls' metaphor is the clearest way to explain Tailscale to anyone.",
        "Tailscale's Coordination Server hands out public keys and addresses, then gets out of the way. Your private keys never leave your device."
      ],
      qa: "What if the Phonebook server has an outage? Existing WireGuard tunnels keep running!"
    },
    {
      points: [
        "Let the 3-beat firewall movie play: both routers block strangers -> both ask a STUN mirror and punch out simultaneously -> direct packets flow through.",
        "Mention the Birthday Paradox for strict corporate/5G NATs: spraying 512 ports hits with >98% probability."
      ],
      qa: "Want to prove the Birthday Paradox live? Click 'Try Birthday Paradox Port Grid' to run the 192-cell simulation."
    },
    {
      points: [
        "Highlight the UX breakthrough: Tailscale never makes you wait for hole punching before packet #1 moves.",
        "Packet #1 rides immediately over an encrypted DERP relay on port 443 (works even on strict hotel Wi-Fi), then silently upgrades to direct UDP ~200ms later."
      ],
      qa: "Can DERP read traffic? Never - it only sees the destination public key header, never the encrypted payload."
    },
    {
      points: [
        "Walk through the four superpowers: Door-Side ACLs (no firewall bottleneck), MagicDNS (human names), Subnets & Exit Nodes (bridge office gear or browse from home), and Tailnet Lock (tamper-proof device signing)."
      ],
      qa: "Chapter 8 of the blog includes a live simulation of a hacked Coordination Server getting blocked by Tailnet Lock."
    },
    {
      points: [
        "Recap bottom-to-top: WireGuard Engine -> Firewall Punching -> Relay & Upgrade -> Central Phonebook -> Policy & Trust.",
        "Closing line: WireGuard is the engine; Tailscale is the steering, GPS, and safety system."
      ],
      qa: "Share the deep-dive blog URL or repo so engineers can run `make test` and explore all 7 Go labs."
    }
  ];

  function renderNotes() {
    const note = speakerNotes[current];
    if (!note) return;
    notesBody.innerHTML = `
      <div style="font-size:13px; color:var(--muted);">Slide ${current + 1}: ${slides[current].dataset.title}</div>
      <ul class="point-list">
        ${note.points.map((p) => `<li style="font-size:14px;">${p}</li>`).join("")}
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

  function togglePause() {
    paused = !paused;
    shell.classList.toggle("is-paused", paused);
    btnPause.setAttribute("aria-pressed", String(paused));
    btnPause.textContent = paused ? "Play (P)" : "Pause (P)";
    document.querySelectorAll("svg").forEach((svg) => {
      if (paused) svg.pauseAnimations?.();
      else svg.unpauseAnimations?.();
    });
  }
  btnPause.addEventListener("click", togglePause);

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
    } else if (e.key.toLowerCase() === "p") {
      togglePause();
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

  // --- SLIDE 1: HUB vs MESH ---
  function setS1(mode) {
    const mesh = mode === "mesh";
    document.getElementById("s1Mesh").style.display = mesh ? "" : "none";
    document.getElementById("s1Hub").style.display = mesh ? "none" : "";
    document.getElementById("s1Title").textContent = mesh ? "WireGuard + Tailscale (Direct Mesh)" : "Traditional VPN (Central Server)";
    document.getElementById("s1Path").textContent = mesh ? "Direct" : "Detour";
    document.getElementById("s1Bottle").textContent = mesh ? "None" : "1 Server";
    document.getElementById("s1Read").textContent = mesh ? "Never" : "Sees all";
    document.querySelectorAll("[data-s1]").forEach((b) => b.classList.toggle("is-active", b.dataset.s1 === mode));
  }
  document.querySelectorAll("[data-s1]").forEach((b) => b.addEventListener("click", () => setS1(b.dataset.s1)));

  // --- BEAT HELPER ---
  const beats = { s2: 0, s4: 0, s7: 0, s8: 0, s9: 0 };

  function setBeatUI(key, idx) {
    beats[key] = idx;
    const bar = document.querySelector(`[data-beats="${key}"]`);
    if (bar) {
      bar.querySelectorAll(".beat-pill").forEach((p, i) => p.classList.toggle("is-active", i === idx));
    }
  }

  // Slide 2 beat
  function applyS2(idx) {
    setBeatUI("s2", idx);
    document.getElementById("s2StrangerLine").setAttribute("stroke-opacity", idx === 2 ? "1" : "0.35");
  }

  // Slide 4 beat (Wi-Fi -> 5G -> Scanner)
  function applyS4(idx) {
    setBeatUI("s4", idx);
    const on5g = idx === 1;
    document.getElementById("s4Wifi").setAttribute("stroke", on5g ? "#3f3f46" : "#0f9d68");
    document.getElementById("s4WifiBox").setAttribute("stroke", on5g ? "#3f3f46" : "#0f9d68");
    document.getElementById("s4PulseWifi").style.display = on5g ? "none" : "";
    document.getElementById("s4FiveG").setAttribute("stroke", on5g ? "#d6157f" : "#3f3f46");
    document.getElementById("s4FiveGBox").setAttribute("stroke", on5g ? "#d6157f" : "#3f3f46");
    document.getElementById("s4Pulse5G").style.display = on5g ? "" : "none";
    document.getElementById("s4BobSub").textContent =
      idx === 2 ? "Scanner ignored (0 bytes)" : on5g ? "Switched to 5G seamlessly" : "Session uninterrupted";
  }

  // Slide 5 animated mesh growth
  const s5Steps = [4, 10, 18, 30];
  let s5Idx = 1;
  function renderS5(n) {
    const stanzas = n * (n - 1);
    const stuck = ((n - 1) * (n - 2)) / 2;
    document.getElementById("s5Count").textContent = `${n} devices`;
    document.getElementById("s5Stanzas").textContent = stanzas.toLocaleString();
    document.getElementById("s5Edits").textContent = String(n);
    document.getElementById("s5Stuck").textContent = stuck.toLocaleString();

    const drawN = Math.min(n, 20);
    const cx = 230, cy = 110, rx = 175, ry = 82;
    const pts = [];
    for (let i = 0; i < drawN; i++) {
      const a = (i / drawN) * Math.PI * 2 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    const op = Math.max(0.16, 0.58 - drawN * 0.02);
    let out = "";
    for (let i = 0; i < drawN; i++) {
      for (let j = i + 1; j < drawN; j++) {
        out += `<line x1="${pts[i][0].toFixed(1)}" y1="${pts[i][1].toFixed(1)}" x2="${pts[j][0].toFixed(1)}" y2="${pts[j][1].toFixed(1)}" stroke="#d6157f" stroke-opacity="${op.toFixed(2)}" stroke-width="1" />`;
      }
    }
    for (let i = 0; i < drawN; i++) {
      out += `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${i === 0 ? 6 : 4.2}" fill="${i === 0 ? "#ffffff" : "#f8d7e5"}" />`;
    }
    document.getElementById("s5MeshSvg").innerHTML = out;
  }
  renderS5(s5Steps[s5Idx]);

  // Slide 7 beat (Deadlock -> Simultaneous Punch -> Open Tunnel)
  function applyS7(idx) {
    setBeatUI("s7", idx);
    const wallA = document.getElementById("s7WallA");
    const wallB = document.getElementById("s7WallB");
    const sparks = document.getElementById("s7PunchSparks");
    const beam = document.getElementById("s7Beam");
    const dot = document.getElementById("s7Dot");
    const title = document.getElementById("s7Title");

    if (idx === 0) {
      wallA.setAttribute("fill", "#dc2626");
      wallB.setAttribute("fill", "#dc2626");
      sparks.style.display = "none";
      beam.style.display = "none";
      dot.style.display = "none";
      title.textContent = "Step 1 - Both Firewalls Block Strangers";
    } else if (idx === 1) {
      wallA.setAttribute("fill", "#d6157f");
      wallB.setAttribute("fill", "#d6157f");
      sparks.style.display = "";
      beam.style.display = "none";
      dot.style.display = "none";
      title.textContent = "Step 2 - Both Fire Out at the Same Instant";
    } else {
      wallA.setAttribute("fill", "#0f9d68");
      wallB.setAttribute("fill", "#0f9d68");
      sparks.style.display = "none";
      beam.style.display = "";
      dot.style.display = "";
      title.textContent = "Step 3 - Direct Encrypted Tunnel Open!";
    }
  }

  // Slide 8 beat (DERP -> Disco Scout -> Direct UDP)
  function applyS8(idx) {
    setBeatUI("s8", idx);
    const arc = document.getElementById("s8DerpArc");
    const derpDot = document.getElementById("s8DerpDot");
    const direct = document.getElementById("s8DirectLine");
    const directDot = document.getElementById("s8DirectDot");
    const lbl = document.getElementById("s8Label");

    if (idx === 0) {
      arc.setAttribute("stroke", "#d97706");
      arc.classList.add("wire-flow");
      derpDot.style.display = "";
      direct.setAttribute("stroke", "#3f3f46");
      direct.classList.remove("wire-flow");
      directDot.style.display = "none";
      lbl.textContent = "0ms - Instant Encrypted Relay (Port 443)";
    } else if (idx === 1) {
      arc.setAttribute("stroke", "#d97706");
      derpDot.style.display = "";
      direct.setAttribute("stroke", "#d6157f");
      direct.classList.add("wire-flow");
      directDot.style.display = "none";
      lbl.textContent = "~200ms - Disco Scouts Probing Direct Shortcut";
    } else {
      arc.setAttribute("stroke", "#3f3f46");
      arc.classList.remove("wire-flow");
      derpDot.style.display = "none";
      direct.setAttribute("stroke", "#0f9d68");
      direct.setAttribute("stroke-width", "4");
      direct.classList.add("wire-flow");
      directDot.style.display = "";
      lbl.textContent = "Upgraded - Direct Encrypted UDP (Zero Drop!)";
    }
  }

  // Slide 9 feature story
  const s9Captions = [
    { cls: "is-ok", text: "Because WireGuard already proved who sent the packet, the destination enforces port rules locally with zero extra hops." },
    { cls: "is-ok", text: "Type ssh prod-db instead of memorizing numbers - every device resolves friendly names locally." },
    { cls: "is-ok", text: "Reach office printers or browse through your home internet using the exact same routing rule." },
    { cls: "is-accent", text: "With Tailnet Lock, you sign every trusted device yourself - even a hacked server cannot sneak a spy in." }
  ];
  function applyS9(idx) {
    beats.s9 = idx;
    document.querySelectorAll("[data-s9]").forEach((b, i) => b.classList.toggle("is-active", i === idx));
    const cap = document.getElementById("s9Caption");
    cap.className = `story-caption ${s9Captions[idx].cls}`;
    cap.textContent = s9Captions[idx].text;
  }
  document.querySelectorAll("[data-s9]").forEach((b) => b.addEventListener("click", () => applyS9(Number(b.dataset.s9))));

  // Slide 10 summary stack
  const s10Specs = {
    tailnet: {
      title: "5. Policy & Trust",
      takeaway: "Turns raw encrypted tunnels into a safe team network - with human names, door-side locks, and tamper-proof device signing.",
      without: "Without this layer: every connected device can reach every port, and you memorize raw IPs.",
      href: "./deep-dive.html#tailnet-features"
    },
    control: {
      title: "4. Central Phonebook",
      takeaway: "Hands out public keys and addresses automatically across every device - private keys never leave your hardware.",
      without: "Without this layer: you edit N × (N − 1) WireGuard config files by hand.",
      href: "./deep-dive.html#control-plane"
    },
    magicsock: {
      title: "3. Relay & Silent Upgrade",
      takeaway: "Starts traffic immediately via encrypted HTTPS/443 relays, then silently switches to direct UDP in the background.",
      without: "Without this layer: strict firewalls stall connections or block UDP completely.",
      href: "./deep-dive.html#derp-magicsock"
    },
    nat: {
      title: "2. Firewall Punching",
      takeaway: "Uses STUN mirrors, simultaneous UDP hole punching, and the Birthday Paradox to connect devices behind home and 5G routers.",
      without: "Without this layer: two devices behind routers sit in permanent deadlock.",
      href: "./deep-dive.html#nat-traversal"
    },
    wg: {
      title: "1. WireGuard Engine",
      takeaway: "Fast, silent, ~4,000-line encrypted tunnel that ties every IP to one key and survives walking from Wi-Fi to 5G.",
      without: "Without this layer: none of the higher layers have a fast, auditable encrypted pipe.",
      href: "./deep-dive.html#cryptokey"
    }
  };
  function applyS10(key) {
    const s = s10Specs[key];
    document.querySelectorAll("[data-s10]").forEach((b) => b.classList.toggle("is-active", b.dataset.s10 === key));
    document.getElementById("s10Title").textContent = s.title;
    document.getElementById("s10Takeaway").textContent = s.takeaway;
    document.getElementById("s10Without").textContent = s.without;
    document.getElementById("s10Link").setAttribute("href", s.href);
  }
  document.querySelectorAll("[data-s10]").forEach((b) => b.addEventListener("click", () => applyS10(b.dataset.s10)));

  // Wire clickable beat pills
  document.querySelectorAll("[data-beats]").forEach((bar) => {
    const key = bar.dataset.beats;
    bar.querySelectorAll(".beat-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        const idx = Number(pill.dataset.beat);
        if (key === "s2") applyS2(idx);
        if (key === "s4") applyS4(idx);
        if (key === "s7") applyS7(idx);
        if (key === "s8") applyS8(idx);
      });
    });
  });

  // Gentle auto-advancing explainer loop for active slide
  setInterval(() => {
    if (paused) return;
    if (current === 1) applyS2((beats.s2 + 1) % 3);
    else if (current === 3) applyS4((beats.s4 + 1) % 3);
    else if (current === 4) {
      s5Idx = (s5Idx + 1) % s5Steps.length;
      renderS5(s5Steps[s5Idx]);
    } else if (current === 6) applyS7((beats.s7 + 1) % 3);
    else if (current === 7) applyS8((beats.s8 + 1) % 3);
    else if (current === 8) applyS9((beats.s9 + 1) % 4);
  }, 3400);

  const m = window.location.hash.match(/^#slide-(\d+)$/);
  goTo(m ? Number(m[1]) - 1 : 0);
})();
