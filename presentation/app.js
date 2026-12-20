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
        "Set the stage warmly: we are going to walk from zero networking background to understanding how Tailscale connects devices anywhere on earth."
      ],
      bridge: "Before we jump into how WireGuard and Tailscale work, let's clear up the #1 confusion around the word 'VPN'."
    },
    {
      points: [
        "1) Consumer VPN (NordVPN, Mullvad): tunnels your browsing out through another country's server to hide your IP — detouring through their VPS is the whole point, and not what this talk is about.",
        "2) Hub-and-spoke private VPN (OpenVPN, IPsec, corporate VPNs): the old way to link your own devices and servers into one private network, where every packet hairpins through one central gateway — creating a bottleneck and a middleman.",
        "3) Mesh private VPN (WireGuard, Tailscale): the same private-network goal, but devices talk directly peer-to-peer with nobody sitting in the middle."
      ],
      bridge: "So that brings us to our core question..."
    },
    {
      points: [
        "Direct peer-to-peer sounds easy on a whiteboard, until you actually push packets across the real internet.",
        "To understand how WireGuard builds a direct tunnel (and where routers push back), we only need three everyday rules."
      ],
      bridge: "Here is Rule #1: how two devices agree on a secret over open Wi-Fi."
    },
    {
      points: [
        "Think of SSH keys (~/.ssh/authorized_keys): your public key (.pub) is safe to share openly across Wi-Fi, while your private key never leaves your device.",
        "With Curve25519 key agreement, mixing your private key + your peer's public key yields the exact same shared secret on both sides — while an eavesdropper only ever sees public + public."
      ],
      bridge: "Now both devices share a secret key and can encrypt traffic. Rule #2: how do private IP addresses cross the public internet?"
    },
    {
      points: [
        "Private addresses like 10.0.0.1 only exist inside your private network - your ISP has no clue where 10.0.0.2 lives.",
        "So we put the locked private letter inside a normal public envelope addressed to the other machine's real internet IP. Your ISP reads the outside only."
      ],
      bridge: "One last rule before WireGuard - Rule #3: what happens when that envelope hits your home Wi-Fi router?"
    },
    {
      points: [
        "Your ISP only gives your whole home ONE public IP, even though you have 10 devices on Wi-Fi.",
        "Your router acts like a building receptionist (NAT): it uses port 'room numbers' to share that 1 IP, writes a temporary sticky note when you send a packet out, and drops any stranger who knocks without a sticky note."
      ],
      bridge: "Keep that receptionist in mind - she stays quiet as long as one side has a public IP, and then causes a huge plot twist later! First, let's see what WireGuard builds from Rules 1 and 2."
    },
    {
      points: [
        "WireGuard packages Rules 1 and 2 (public-key crypto + encapsulated tunnel) into ~4,000 lines of crystal-clear kernel code.",
        "As long as one peer sits at a static public IP, WireGuard sails cleanly through Rule 3's router using three deliberate design choices."
      ],
      bridge: "Before we unpack those three choices, let's see what actually setting up WireGuard looks like."
    },
    {
      points: [
        "Setting up raw WireGuard takes three small steps: generate a keypair with wg genkey | tee priv | wg pubkey, write /etc/wireguard/wg0.conf, and run wg-quick up wg0.",
        "Notice the structure: one [Interface] block for yourself, plus one [Peer] block for every remote machine you talk to. You mirror the file on the public VPS (leaving out Endpoint since your laptop sits behind NAT; ListenPort is required on the VPS and optional on the NATed laptop)."
      ],
      bridge: "Look closely at that AllowedIPs line inside [Peer] - that brings us to Choice #1..."
    },
    {
      points: [
        "Encryption from Rule 1 proves a packet came from SOME peer listed in wg0.conf, not WHICH inner IP they are allowed to claim — if another peer (like a branch router with AllowedIPs = 10.0.0.0/24) is compromised, it holds a valid key.",
        "WireGuard (wg0) runs directly inside your receiving VPS — no middleman. It checks the exact same AllowedIPs config lines on inbound packets using longest-prefix match: Alice's 10.0.0.2/32 beats Mallory's 10.0.0.0/24, so Mallory claiming src 10.0.0.2 is dropped at wg0 before VPS apps ever see it."
      ],
      bridge: "Now Choice #2: how should WireGuard actually ship these encrypted packets over port 51820?"
    },
    {
      points: [
        "Compare TCP (phone call: confirms every word, retries when noisy) vs UDP (postcards: drop datagrams through port 51820).",
        "Apps inside the tunnel already use TCP. When Wi-Fi drops a packet, outer TCP stalls while inner TCP piles duplicate retries into the queue — AND unlike SSH port 22, UDP lets WireGuard return zero bytes to port scanners."
      ],
      bridge: "And because UDP postcards aren't tied to a single IP address, we get Choice #3 for free..."
    },
    {
      points: [
        "Walk out of your house and switch from Wi-Fi onto 5G mid-SSH session.",
        "Because the VPS didn't hardcode your laptop's IP, it verifies your cryptographic key first and silently updates your return address — so SSH stays alive and spoofers can't hijack your route."
      ],
      bridge: "Notice the two hidden assumptions in everything we just built: one hand-edited wg0.conf pair, and one static Public VPS. Now let's see what happens when we try 20 laptops..."
    },
    {
      points: [
        "This is the plot twist of the whole talk: everything we just saw worked great between your laptop and ONE static public VPS.",
        "Now imagine trying to connect 20 laptops directly to each other with raw WireGuard."
      ],
      bridge: "Here is Wall #1..."
    },
    {
      points: [
        "WireGuard is decentralized by design - there is no central server. Every laptop must store a manual list of all other laptops: N x (N - 1).",
        "With 20 laptops that's 380 entries. If 1 laptop gets stolen at a cafe, you have to manually edit all 19 other machines."
      ],
      bridge: "Even if you wrote a script to edit all 20 config files, you immediately slam into Wall #2..."
    },
    {
      points: [
        "Remember our building receptionist from Slide 6? Now BOTH Laptop A (home Wi-Fi) and Laptop B (5G) sit behind receptionists!",
        "Neither knows the other's dynamic port, and whoever knocks first gets dropped at the door - a total chicken-and-egg deadlock."
      ],
      bridge: "That exact wall is why Tailscale was built. Let's watch Tailscale knock down each wall one by one."
    },
    {
      points: [
        "Fix #1: Central Phonebook (control plane), Direct Calls (data plane). Tailscale's server hands out public locks and IPs (NetMap), while your private keys and actual calls stay device-to-device.",
        "Passport (MachineKey) vs Tunnel Key (NodeKey) keeps your IP stable when rotating keys - and if the Phonebook goes down for 5 minutes, live calls keep talking!"
      ],
      bridge: "The Phonebook solved Wall #1 (380 manual configs). Now how does Tailscale break Wall #2 - the chicken-and-egg deadlock?"
    },
    {
      points: [
        "Fix #2: Both sides ask a 'What's my IP & port?' mirror (STUN), share those ports via the Phonebook, and knock at the exact same instant.",
        "Even though Alice's first packet gets dropped at Bob's door, sending it forced ALICE'S receptionist to write a sticky note - so 50ms later, Bob's packet walks right through!"
      ],
      bridge: "That works great for home Wi-Fi routers. What if Bob is on a strict corporate or 5G router that rolls a brand-new random port every time?"
    },
    {
      points: [
        "Fix #2b: The Birthday Room trick! Just like only 23 random people are needed before two share a birthday (253 pairs), Alice sprays 512 outbound sticky notes while Bob's strict router rolls 512 random ports toward Alice's 1 fixed port.",
        "512 x 512 = 262,144 pairs across 65,000 ports gives a >98% chance of collision!"
      ],
      bridge: "And what if BOTH sides are behind strict routers, or annoying hotel Wi-Fi blocks UDP completely?"
    },
    {
      points: [
        "Fix #3: The Blind Post Office (DERP) running on normal web port 443 - firewalls almost never block 443 because it breaks the normal internet.",
        "Packet #1 starts immediately via DERP (still WireGuard-encrypted, so DERP is completely blind!), while Tailscale silently punches a direct shortcut in the background and flips live with zero disconnect."
      ],
      bridge: "Once every device has a synced Phonebook and instant direct/relayed tunnels, four final safeguards drop right into place."
    },
    {
      points: [
        "1) Door-Side Bouncer (ACLs): the database itself blocks forbidden ports locally - less load on Tailscale, zero middleman.",
        "2) Contacts List (MagicDNS): type prod-db instead of raw numbers.",
        "3) Office Bridge (/24) & Home Exit (0.0.0.0/0): literally just extra rows in WireGuard's address table.",
        "4) Your Wax Seal (Tailnet Lock): your devices SIGN every real teammate's key so even a hacked Phonebook can't sneak in a spy!"
      ],
      bridge: "Let's wrap the entire story into one single sentence."
    },
    {
      points: [
        "Deliver the closing punchline clearly: WireGuard is the fast, silent engine; Tailscale is the phonebook, the shortcuts, and the safety system."
      ],
      bridge: "And if anyone wants to read the full deep dive or run the Go labs after this talk..."
    },
    {
      points: [
        "Point the audience to the companion deep-dive blog and the 7 runnable Go labs (`make test` / `make present`).",
        "Open the floor for Q&A!"
      ],
      bridge: "Thank you - happy to take questions!"
    }
  ];

  function renderNotes() {
    const note = speakerNotes[current];
    if (!note) return;
    notesBody.innerHTML = `
      <div style="font-size:13px; color:var(--muted); margin-bottom:6px;">Slide ${String(current + 1).padStart(2, "0")} / ${slides.length} · ${slides[current].dataset.title}</div>
      <ul>
        ${note.points.map((p) => `<li>${p}</li>`).join("")}
      </ul>
      <div class="notes-bridge"><strong>Transition to next slide:</strong> ${note.bridge}</div>
    `;
  }

  function renderOverview() {
    overviewGrid.innerHTML = slides
      .map(
        (s, idx) => `
        <button class="overview-card ${idx === current ? "is-current" : ""}" type="button" data-jump="${idx}">
          <span class="overview-num">${String(idx + 1).padStart(2, "0")} · ${s.dataset.section}</span>
          <span class="overview-title">${s.dataset.title}</span>
          <span class="overview-sub">${s.dataset.sub}</span>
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
    sectionTrack.textContent = active.dataset.section || "";
    counterEl.textContent = `${String(current + 1).padStart(2, "0")} / ${slides.length}`;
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

  function togglePause() {
    paused = !paused;
    shell.classList.toggle("is-paused", paused);
    btnPause.setAttribute("aria-pressed", String(paused));
    btnPause.textContent = paused ? "Play" : "Pause";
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

  // --- Slide 11 (index 10): Wi-Fi <-> 5G Roaming ---
  let s10On5G = false;
  function applyS10Roam(on5g) {
    s10On5G = on5g;
    document.getElementById("s10Wifi").setAttribute("stroke", on5g ? "#d4d4d8" : "#0f766e");
    document.getElementById("s10WifiBox").setAttribute("stroke", on5g ? "#d4d4d8" : "#0f766e");
    document.getElementById("s10PulseWifi").style.display = on5g ? "none" : "";
    document.getElementById("s10FiveG").setAttribute("stroke", on5g ? "#d6157f" : "#d4d4d8");
    document.getElementById("s10FiveGBox").setAttribute("stroke", on5g ? "#d6157f" : "#d4d4d8");
    document.getElementById("s10Pulse5G").style.display = on5g ? "" : "none";
    document.getElementById("s10BobSub").textContent = on5g ? "Followed to 5G smoothly" : "Call never drops";
    const st = document.getElementById("s10Status");
    if (st) st.textContent = on5g ? "Roamed to 5G" : "Active on Wi-Fi";
  }

  // --- Slide 13 (index 12): Growing Mesh ---
  const s12Steps = [4, 10, 20, 30];
  let s12Idx = 2;
  function renderS12(n) {
    const stanzas = n * (n - 1);
    const stuck = ((n - 1) * (n - 2)) / 2;
    document.getElementById("s12Count").textContent = `${n} laptops`;
    document.getElementById("s12Stanzas").textContent = stanzas.toLocaleString();
    document.getElementById("s12Edits").textContent = String(n - 1);
    document.getElementById("s12Stuck").textContent = stuck.toLocaleString();

    const drawN = Math.min(n, 20);
    const cx = 230, cy = 105, rx = 175, ry = 78;
    const pts = [];
    for (let i = 0; i < drawN; i++) {
      const a = (i / drawN) * Math.PI * 2 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }
    const op = Math.max(0.16, 0.52 - drawN * 0.018);
    let out = "";
    for (let i = 0; i < drawN; i++) {
      for (let j = i + 1; j < drawN; j++) {
        out += `<line x1="${pts[i][0].toFixed(1)}" y1="${pts[i][1].toFixed(1)}" x2="${pts[j][0].toFixed(1)}" y2="${pts[j][1].toFixed(1)}" stroke="#d6157f" stroke-opacity="${op.toFixed(2)}" stroke-width="1" />`;
      }
    }
    for (let i = 0; i < drawN; i++) {
      out += `<circle cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${i === 0 ? 6 : 4.2}" fill="${i === 0 ? "#d6157f" : "#09090b"}" />`;
    }
    document.getElementById("s12MeshSvg").innerHTML = out;
  }
  renderS12(s12Steps[s12Idx]);

  // --- Slide 16 (index 15): STUN Hole Punch ---
  let s15Beat = 0;
  function setBeatBar(key, idx) {
    const bar = document.querySelector(`[data-beats="${key}"]`);
    if (bar) bar.querySelectorAll(".beat-step").forEach((p, i) => p.classList.toggle("is-active", i === idx));
  }
  function applyS15(idx) {
    s15Beat = idx;
    setBeatBar("s15", idx);
    const wA = document.getElementById("s15WallA");
    const wB = document.getElementById("s15WallB");
    const sp = document.getElementById("s15Sparks");
    const bm = document.getElementById("s15Beam");
    const dt = document.getElementById("s15Dot");
    const t = document.getElementById("s15Title");
    if (idx === 0) {
      wA.setAttribute("fill", "#be123c"); wB.setAttribute("fill", "#be123c");
      sp.style.display = "none"; bm.style.display = "none"; dt.style.display = "none";
      t.textContent = "Step 1 - Both doors locked";
    } else if (idx === 1) {
      wA.setAttribute("fill", "#d6157f"); wB.setAttribute("fill", "#d6157f");
      sp.style.display = ""; bm.style.display = "none"; dt.style.display = "none";
      t.textContent = "Step 2 - Both knock outbound to write sticky notes";
    } else {
      wA.setAttribute("fill", "#0f766e"); wB.setAttribute("fill", "#0f766e");
      sp.style.display = "none"; bm.style.display = ""; dt.style.display = "";
      t.textContent = "Step 3 - Direct tunnel open";
    }
  }

  // --- Slide 18 (index 17): DERP -> Direct ---
  let s17Beat = 0;
  function applyS17(idx) {
    s17Beat = idx;
    setBeatBar("s17", idx);
    const arc = document.getElementById("s17DerpArc");
    const dDot = document.getElementById("s17DerpDot");
    const dir = document.getElementById("s17DirectLine");
    const dirDot = document.getElementById("s17DirectDot");
    const lbl = document.getElementById("s17Label");
    if (idx === 0) {
      arc.setAttribute("stroke", "#b45309"); arc.classList.add("wire-flow"); dDot.style.display = "";
      dir.setAttribute("stroke", "#d4d4d8"); dir.classList.remove("wire-flow"); dirDot.style.display = "none";
      lbl.textContent = "0ms - Instant start via blind post office (443)";
    } else if (idx === 1) {
      arc.setAttribute("stroke", "#b45309"); dDot.style.display = "";
      dir.setAttribute("stroke", "#d6157f"); dir.classList.add("wire-flow"); dirDot.style.display = "none";
      lbl.textContent = "~200ms - Knocking for a direct shortcut";
    } else {
      arc.setAttribute("stroke", "#d4d4d8"); arc.classList.remove("wire-flow"); dDot.style.display = "none";
      dir.setAttribute("stroke", "#0f766e"); dir.setAttribute("stroke-width", "3.5"); dir.classList.add("wire-flow"); dirDot.style.display = "";
      lbl.textContent = "Upgraded - Direct tunnel (same IP, zero drop)";
    }
  }

  setInterval(() => {
    if (paused) return;
    if (current === 10) applyS10Roam(!s10On5G);
    else if (current === 12) {
      s12Idx = (s12Idx + 1) % s12Steps.length;
      renderS12(s12Steps[s12Idx]);
    } else if (current === 15) applyS15((s15Beat + 1) % 3);
    else if (current === 17) applyS17((s17Beat + 1) % 3);
  }, 3200);

  const m = window.location.hash.match(/^#slide-(\d+)$/);
  goTo(m ? Number(m[1]) - 1 : 0);
})();
