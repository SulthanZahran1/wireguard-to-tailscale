package cryptokey

import (
	"errors"
	"net/netip"
	"testing"

	"wireguard-to-tailscale/pkg/labnet"
)

func mustPrefix(s string) netip.Prefix { return netip.MustParsePrefix(s) }
func mustAddr(s string) netip.Addr     { return netip.MustParseAddr(s) }

func TestLongestPrefixMatchAndExitNode(t *testing.T) {
	r := NewRouter()
	alice := labnet.NewKeyPair()
	gateway := labnet.NewKeyPair()
	exitNode := labnet.NewKeyPair()

	if err := r.AddPeer(Peer{
		Name:       "exit-node",
		PublicKey:  exitNode.Pub,
		AllowedIPs: []netip.Prefix{mustPrefix("0.0.0.0/0")},
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.AddPeer(Peer{
		Name:       "office-gw",
		PublicKey:  gateway.Pub,
		AllowedIPs: []netip.Prefix{mustPrefix("10.20.0.0/16")},
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.AddPeer(Peer{
		Name:       "alice-laptop",
		PublicKey:  alice.Pub,
		AllowedIPs: []netip.Prefix{mustPrefix("10.20.1.5/32")},
	}); err != nil {
		t.Fatal(err)
	}

	// /32 beats /16 beats /0
	p, pref, err := r.RouteOutbound(labnet.IPPacket{Src: mustAddr("10.20.0.1"), Dst: mustAddr("10.20.1.5")})
	if err != nil || p.Name != "alice-laptop" || pref != mustPrefix("10.20.1.5/32") {
		t.Fatalf("expected alice-laptop via /32, got %v (%v, %v)", p.Name, pref, err)
	}

	// Other host in 10.20.0.0/16 hits office-gw
	p, _, err = r.RouteOutbound(labnet.IPPacket{Src: mustAddr("10.20.0.1"), Dst: mustAddr("10.20.9.9")})
	if err != nil || p.Name != "office-gw" {
		t.Fatalf("expected office-gw, got %v (%v)", p.Name, err)
	}

	// Public internet hits exit-node
	p, _, err = r.RouteOutbound(labnet.IPPacket{Src: mustAddr("10.20.0.1"), Dst: mustAddr("1.1.1.1")})
	if err != nil || p.Name != "exit-node" {
		t.Fatalf("expected exit-node, got %v (%v)", p.Name, err)
	}
}

func TestInboundReversePathBlocksSpoofing(t *testing.T) {
	r := NewRouter()
	alice := labnet.NewKeyPair()
	mallory := labnet.NewKeyPair()

	_ = r.AddPeer(Peer{Name: "alice", PublicKey: alice.Pub, AllowedIPs: []netip.Prefix{mustPrefix("10.0.0.2/32")}})
	_ = r.AddPeer(Peer{Name: "mallory", PublicKey: mallory.Pub, AllowedIPs: []netip.Prefix{mustPrefix("10.0.0.0/24")}})

	// Mallory owns /24, Alice owns /32 inside that /24.
	// If Mallory decrypts cleanly with Mallory's key but claims Src=10.0.0.2 (Alice's /32),
	// LPM says 10.0.0.2 belongs to Alice -> MUST BE DROPPED.
	err := r.ValidateInbound(mallory.Pub, labnet.IPPacket{
		Src: mustAddr("10.0.0.2"),
		Dst: mustAddr("10.0.0.1"),
	})
	if !errors.Is(err, ErrSourceSpoof) {
		t.Fatalf("expected ErrSourceSpoof, got %v", err)
	}

	// Mallory claiming 10.0.0.99 (covered by /24, not overridden) succeeds.
	err = r.ValidateInbound(mallory.Pub, labnet.IPPacket{
		Src: mustAddr("10.0.0.99"),
		Dst: mustAddr("10.0.0.1"),
	})
	if err != nil {
		t.Fatalf("expected valid inbound packet from mallory, got %v", err)
	}
}

func TestDuplicateExactPrefixStealsRoute(t *testing.T) {
	r := NewRouter()
	p1 := labnet.NewKeyPair()
	p2 := labnet.NewKeyPair()

	_ = r.AddPeer(Peer{Name: "peer-1", PublicKey: p1.Pub, AllowedIPs: []netip.Prefix{mustPrefix("10.0.0.5/32")}})
	_ = r.AddPeer(Peer{Name: "peer-2", PublicKey: p2.Pub, AllowedIPs: []netip.Prefix{mustPrefix("10.0.0.5/32")}})

	peer, _, err := r.RouteOutbound(labnet.IPPacket{Dst: mustAddr("10.0.0.5")})
	if err != nil || peer.Name != "peer-2" {
		t.Fatalf("expected peer-2 to steal exact prefix, got %v (%v)", peer.Name, err)
	}

	// Peer 1 can no longer send packets claiming 10.0.0.5 either.
	if err := r.ValidateInbound(p1.Pub, labnet.IPPacket{Src: mustAddr("10.0.0.5"), Dst: mustAddr("10.0.0.1")}); !errors.Is(err, ErrSourceSpoof) {
		t.Fatalf("expected peer-1 inbound to fail after route steal, got %v", err)
	}
}
