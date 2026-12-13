package noise

import (
	"errors"
	"net/netip"
	"testing"
	"time"

	"wireguard-to-tailscale/pkg/labnet"
)

func TestHandshakeTransportReplayAndRoaming(t *testing.T) {
	aliceKP := labnet.NewKeyPair()
	bobKP := labnet.NewKeyPair()

	alice := NewNode("alice", aliceKP)
	bob := NewNode("bob", bobKP)

	// Deterministic increasing clock
	now := time.Unix(1700000000, 0)
	alice.nowFunc = func() time.Time { now = now.Add(time.Second); return now }

	aliceWiFi := netip.MustParseAddrPort("198.51.100.10:51820")
	alice5G := netip.MustParseAddrPort("203.0.113.77:41234")
	bobAddr := netip.MustParseAddrPort("192.0.2.5:51820")

	alice.AddPeer("bob", bobKP.Pub, bobAddr)
	bob.AddPeer("alice", aliceKP.Pub, aliceWiFi)

	// 1-RTT Handshake
	initMsg, err := alice.Initiate(bobKP.Pub)
	if err != nil {
		t.Fatalf("initiate: %v", err)
	}
	respMsg, bobSess, err := bob.HandleInit(aliceWiFi, initMsg)
	if err != nil {
		t.Fatalf("handle init: %v", err)
	}
	aliceSess, err := alice.HandleResp(bobAddr, respMsg)
	if err != nil {
		t.Fatalf("handle resp: %v", err)
	}

	// Replaying the exact same HandshakeInit MUST silently drop (timestamp not strictly greater)
	if _, _, err := bob.HandleInit(aliceWiFi, initMsg); !errors.Is(err, ErrSilentDrop) {
		t.Fatalf("expected replayed init to silently drop, got %v", err)
	}

	// Transport packet 0 -> 1 -> 2, delivered out of order (2 before 1)
	m0 := alice.Seal(aliceSess, []byte("pkt-0"))
	m1 := alice.Seal(aliceSess, []byte("pkt-1"))
	m2 := alice.Seal(aliceSess, []byte("pkt-2"))

	pt0, _, roamed, err := bob.Open(aliceWiFi, m0)
	if err != nil || string(pt0) != "pkt-0" || roamed {
		t.Fatalf("open m0: pt=%q roamed=%v err=%v", pt0, roamed, err)
	}
	// Deliver m2 before m1 (out-of-order UDP is valid!)
	if pt2, _, _, err := bob.Open(aliceWiFi, m2); err != nil || string(pt2) != "pkt-2" {
		t.Fatalf("out-of-order m2 failed: %v", err)
	}
	if pt1, _, _, err := bob.Open(aliceWiFi, m1); err != nil || string(pt1) != "pkt-1" {
		t.Fatalf("delayed m1 failed: %v", err)
	}
	// Replaying m1 MUST silently drop
	if _, _, _, err := bob.Open(aliceWiFi, m1); !errors.Is(err, ErrSilentDrop) {
		t.Fatalf("expected replay drop on m1, got %v", err)
	}

	// Roaming: Alice switches from WiFi to 5G without redoing the handshake!
	m3 := alice.Seal(aliceSess, []byte("hello-from-5g"))
	pt3, _, roamed, err := bob.Open(alice5G, m3)
	if err != nil || string(pt3) != "hello-from-5g" || !roamed {
		t.Fatalf("expected roaming on m3: pt=%q roamed=%v err=%v", pt3, roamed, err)
	}
	if got := bob.PeerEndpoint(aliceKP.Pub); got != alice5G {
		t.Fatalf("expected bob's endpoint for alice to update to %s, got %s", alice5G, got)
	}

	// Forged packet from attacker IP MUST NOT hijack Alice's roaming endpoint!
	forged := m3
	forged.Ciphertext = append([]byte(nil), m3.Ciphertext...)
	forged.Ciphertext[0] ^= 0xff
	attacker := netip.MustParseAddrPort("198.51.100.250:9999")
	if _, _, _, err := bob.Open(attacker, forged); !errors.Is(err, ErrSilentDrop) {
		t.Fatalf("expected forged packet drop, got %v", err)
	}
	if got := bob.PeerEndpoint(aliceKP.Pub); got != alice5G {
		t.Fatalf("forged packet hijacked endpoint to %s!", got)
	}

	// Bob replies to Alice's new session cleanly
	reply := bob.Seal(bobSess, []byte("welcome-back"))
	ptReply, _, _, err := alice.Open(bobAddr, reply)
	if err != nil || string(ptReply) != "welcome-back" {
		t.Fatalf("bob reply failed: %v", err)
	}
}

func TestUnknownPeerSilentlyDropped(t *testing.T) {
	stranger := NewNode("stranger", labnet.NewKeyPair())
	bobKP := labnet.NewKeyPair()
	bob := NewNode("bob", bobKP)
	stranger.AddPeer("bob", bobKP.Pub, netip.MustParseAddrPort("192.0.2.5:51820"))

	initMsg, err := stranger.Initiate(bobKP.Pub)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := bob.HandleInit(netip.MustParseAddrPort("198.51.100.9:1234"), initMsg); !errors.Is(err, ErrSilentDrop) {
		t.Fatalf("expected silent drop for unknown peer, got %v", err)
	}
}
