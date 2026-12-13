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
        "Start with the contrast everyone already feels: a normal VPN detours all your traffic (Laptop -> VPN's VPS -> Target), creating a single bottleneck.",
        "WireGuard builds fast, direct locked tunnels between devices, and Tailscale makes WireGuard effortless across home Wi-Fi, 5G, and offices."
      ],
      qa: "If someone asks 'Isn't Tailscale still centralized?' - preview Slide 6: Central Phonebook, Direct Calls."
    },
    {
      points: [
        "Walk through three everyday analogies (permisalan):",
        "1) Lock & Key: you give your public lock to others and keep the private key to yourself - snoopers only see lock + lock, never key + lock.",
        "2) Sealed Letter in an Envelope: your private packet sits locked inside a public envelope so the ISP can deliver it without reading inside.",
        "3) Building Receptionist (NAT): your whole house shares 1 public IP using port 'room numbers' and sticky notes - strangers with no sticky note get dropped."
      ],
      qa: "Technical term if asked: CIDR /N freezes N of 32 bits (/32 = 1 house, /24 = 256, /16 = 65,536, /0 = everywhere)."
    },
    {
      points: [
        "Explain WireGuard's 'Exact House Beats the Whole Street' rule: every IP prefix is tied to one key in both directions.",
        "Even if Mallory owns the whole street (/24), Alice's exact house (/32) is more specific - so if Mallory sends an envelope with Alice's return address, WireGuard drops it."
      ],
      qa: "Technical term: Cryptokey Routing (AllowedIPs) using Longest Prefix Match."
    },
    {
      points: [
        "Phone Call (TCP) vs Postcards (UDP): most apps inside your tunnel already use TCP. Running TCP inside TCP triggers a retry storm on bad Wi-Fi.",
        "Silent mail slot: unlike SSH (port 22 answers every knock), WireGuard returns zero bytes to unknown keys or scanners.",
        "Walking Wi-Fi -> 5G: because postcards aren't tied to one IP, the VPS verifies your key and silently updates your return address without dropping SSH."
      ],
      qa: "How does UDP stop replayed postcards if they arrive out of order? A sliding checklist (bitmap) of seen packet counters."
    },
    {
      points: [
        "Why raw WireGuard stops scaling: it is decentralized by design, so every laptop holds a manual list of every other laptop (N × (N − 1)).",
        "Lose 1 laptop out of 20? You have to edit all 19 other machines by hand.",
        "Worse: two laptops behind home Wi-Fi and 5G hit a chicken-and-egg deadlock - neither receptionist expects the other, so whoever knocks first gets dropped!"
      ],
      qa: "Note the distinction: roaming works toward a public VPS, whereas NAT-to-NAT from scratch stalls in raw WireGuard."
    },
    {
      points: [
        "Tailscale's big insight: Central Phonebook (control plane), Direct Calls (data plane).",
        "Passport (MachineKey) vs Tunnel Key (NodeKey): keeping the passport constant means you can rotate your WireGuard key without losing your IP.",
        "If the Phonebook goes offline for 5 minutes, existing direct calls keep talking - you just can't update the mesh until it's back."
      ],
      qa: "Coord builds the NetMap (public locks + IPs), never sees private keys, and never touches direct data."
    },
    {
      points: [
        "How Tailscale breaks the chicken-and-egg deadlock:",
        "1) Ask a 'What's my IP & port?' mirror (STUN).",
        "2) Both knock at the exact same moment - even if Alice's first packet gets dropped at Bob's door, sending it forces Alice's receptionist to write a sticky note so Bob's reply walks right in!",
        "3) Strict corporate/5G router (Hard NAT) rolls a fresh random port per peer? Use the Birthday Room trick: 23 people share a birthday, and 512 × 512 random ports collide >98% of the time!"
      ],
      qa: "Why not spray 10,000 ports? Cheap home routers have small sticky-note tables and could choke."
    },
    {
      points: [
        "What if annoying hotel/office Wi-Fi blocks UDP, or both sides are behind strict Hard NATs?",
        "Tailscale starts packet #1 immediately through a Blind Post Office (DERP) on normal web port 443 - firewalls never block 443 because it breaks the normal internet.",
        "DERP cannot read your sealed letters, and the moment direct hole punching succeeds, Tailscale flips live to direct while your inner IP stays identical."
      ],
      qa: "Technical names: DERP (Detoured Encrypted Routing Protocol) + MagicSock + Disco probes."
    },
    {
      points: [
        "Four safeguards built right on top of the NetMap:",
        "1) Door-Side Bouncer (ACLs): the database itself blocks forbidden ports locally - less load on Tailscale, zero middleman.",
        "2) Contacts List (MagicDNS): type prod-db instead of memorizing numbers.",
        "3) Office Bridge & Exit Node: literally just AllowedIPs (/24 for an office printer, 0.0.0.0/0 for browsing via home).",
        "4) Your Wax Seal (Tailnet Lock): you sign every real teammate's NodeKey so even a hacked Phonebook cannot sneak in a stranger."
      ],
      qa: "Be precise on stage: Tailnet Lock SIGNS each NodeKey (authenticity); WireGuard ENCRYPTS traffic (confidentiality)."
    },
    {
      points: [
        "Recap the five analogies bottom-to-top: Locked Postcards -> Mirror & Birthday Room -> Blind Post Office -> Central Phonebook -> Door-Side Bouncer & Wax Seal.",
        "One-sentence takeaway: WireGuard is the fast, silent engine; Tailscale is the phonebook, firewall-puncher, and safety system."
      ],
      qa: "Invite engineers in the room to try the interactive labs in the companion deep-dive page or run `make test` in the repo."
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

  // --- SLIDE 1 ---
  function setS1(mode) {
    const mesh = mode === "mesh";
    document.getElementById("s1Mesh").style.display = mesh ? "" : "none";
    document.getElementById("s1Hub").style.display = mesh ? "none" : "";
    document.getElementById("s1Title").textContent = mesh ? "Direct Mesh (WireGuard + Tailscale)" : "Old VPN (Detour Through 1 VPS)";
    document.getElementById("s1Path").textContent = mesh ? "Direct" : "Detour";
    document.getElementById("s1Bottle").textContent = mesh ? "None" : "1 VPS";
    document.getElementById("s1Read").textContent = mesh ? "Never" : "Sees all";
    document.querySelectorAll("[data-s1]").forEach((b) => b.classList.toggle("is-active", b.dataset.s1 === mode));
  }
  document.querySelectorAll("[data-s1]").forEach((b) => b.addEventListener("click", () => setS1(b.dataset.s1)));

  // --- BEATS ---
  const beats = { s2: 0, s4: 0, s7: 0, s8: 0, s9: 0 };

  function setBeatUI(key, idx) {
    beats[key] = idx;
    const bar = document.querySelector(`[data-beats="${key}"]`);
    if (bar) bar.querySelectorAll(".beat-pill").forEach((p, i) => p.classList.toggle("is-active", i === idx));
  }

  function applyS2(idx) {
    setBeatUI("s2", idx);
    document.getElementById("s2StrangerLine").setAttribute("stroke-opacity", idx === 2 ? "1" : "0.35");
  }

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
      idx === 2 ? "Stranger ignored (0 bytes)" : on5g ? "Followed to 5G smoothly" : "Call never drops";
  }

  const s5Steps = [4, 10, 20, 30];
  let s5Idx = 1;
  function renderS5(n) {
    const stanzas = n * (n - 1);
    const stuck = ((n - 1) * (n - 2)) / 2;
    document.getElementById("s5Count").textContent = `${n} laptops`;
    document.getElementById("s5Stanzas").textContent = stanzas.toLocaleString();
    document.getElementById("s5Edits").textContent = String(n - 1);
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
      title.textContent = "Step 1 - Chicken-and-Egg Deadlock";
    } else if (idx === 1) {
      wallA.setAttribute("fill", "#d6157f");
      wallB.setAttribute("fill", "#d6157f");
      sparks.style.display = "";
      beam.style.display = "none";
      dot.style.display = "none";
      title.textContent = "Step 2 - Both Knock Outbound to Write Sticky Notes";
    } else {
      wallA.setAttribute("fill", "#0f9d68");
      wallB.setAttribute("fill", "#0f9d68");
      sparks.style.display = "none";
      beam.style.display = "";
      dot.style.display = "";
      title.textContent = "Step 3 - Both Doors Open · Direct Tunnel Live!";
    }
  }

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
      lbl.textContent = "0ms - Instant Start via Blind Post Office (443)";
    } else if (idx === 1) {
      arc.setAttribute("stroke", "#d97706");
      derpDot.style.display = "";
      direct.setAttribute("stroke", "#d6157f");
      direct.classList.add("wire-flow");
      directDot.style.display = "none";
      lbl.textContent = "~200ms - Knocking for a Direct Shortcut";
    } else {
      arc.setAttribute("stroke", "#3f3f46");
      arc.classList.remove("wire-flow");
      derpDot.style.display = "none";
      direct.setAttribute("stroke", "#0f9d68");
      direct.setAttribute("stroke-width", "4");
      direct.classList.add("wire-flow");
      directDot.style.display = "";
      lbl.textContent = "Upgraded - Direct Tunnel (Same IP, Zero Drop!)";
    }
  }

  const s9Captions = [
    { cls: "is-ok", text: "Because WireGuard already proved who knocked, the database checks port permissions at its own door - less load on Tailscale and zero extra hops." },
    { cls: "is-ok", text: "Type ssh prod-db instead of memorizing numbers - every device resolves friendly names locally." },
    { cls: "is-ok", text: "Reach an office printer (/24) or surf through your home Wi-Fi (0.0.0.0/0) using the exact same address table." },
    { cls: "is-accent", text: "You stamp every real teammate's key with your own wax seal (signing key) - even a hacked Phonebook can't sneak in a stranger." }
  ];
  function applyS9(idx) {
    beats.s9 = idx;
    document.querySelectorAll("[data-s9]").forEach((b, i) => b.classList.toggle("is-active", i === idx));
    const cap = document.getElementById("s9Caption");
    cap.className = `story-caption ${s9Captions[idx].cls}`;
    cap.textContent = s9Captions[idx].text;
  }
  document.querySelectorAll("[data-s9]").forEach((b) => b.addEventListener("click", () => applyS9(Number(b.dataset.s9))));

  const s10Specs = {
    tailnet: {
      title: "5. Bouncer & Wax Seal",
      takeaway: "Each server checks its own door (ACLs), devices get friendly names (MagicDNS), and your own wax seal (Tailnet Lock) blocks rogue keys even if the Phonebook is hacked.",
      without: "Without this layer: every connected device can touch every port, and you blindly trust the Phonebook.",
      href: "./deep-dive.html#tailnet-features"
    },
    control: {
      title: "4. Central Phonebook",
      takeaway: "Hands out everyone's locks and addresses automatically - and separates your permanent passport (MachineKey) from your rotating tunnel key (NodeKey).",
      without: "Without this layer: you edit N × (N − 1) configs by hand whenever a laptop joins or gets stolen.",
      href: "./deep-dive.html#control-plane"
    },
    magicsock: {
      title: "3. Blind Post Office",
      takeaway: "Starts instantly over normal web port 443 (DERP) so annoying Wi-Fi never blocks you, then flips silently to direct while your IP stays identical.",
      without: "Without this layer: strict hotel Wi-Fi or Hard ↔ Hard routers leave you stuck.",
      href: "./deep-dive.html#derp-magicsock"
    },
    nat: {
      title: "2. Mirror & Birthday Room",
      takeaway: "Asks a 'what's my IP' mirror (STUN), knocks together to write sticky notes, and uses the Birthday Room trick (512 × 512) to beat strict routers.",
      without: "Without this layer: two devices behind home Wi-Fi and 5G stay stuck in chicken-and-egg deadlock.",
      href: "./deep-dive.html#nat-traversal"
    },
    wg: {
      title: "1. Locked Postcards",
      takeaway: "Fast, silent WireGuard tunnel: exact house beats the whole street, UDP postcards prevent retry storms, and calls survive walking from Wi-Fi to 5G.",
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
