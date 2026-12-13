package tailnet

import (
	"errors"
	"net/netip"
	"testing"

	"wireguard-to-tailscale/pkg/labnet"
)

func TestReceiverEnforcedACLs(t *testing.T) {
	engLaptop := netip.MustParseAddr("100.64.0.10")
	internLaptop := netip.MustParseAddr("100.64.0.20")
	prodDB := netip.MustParseAddr("100.64.0.50")

	// Compiled PacketFilter shipped to prodDB: only engLaptop on TCP 5432
	dbRules := []FilterRule{
		{
			AllowedSrcIPs: []netip.Prefix{netip.PrefixFrom(engLaptop, 32)},
			Proto:         "tcp",
			DstPorts:      []uint16{5432},
		},
	}

	if !EvaluateInboundACL(dbRules, labnet.IPPacket{Src: engLaptop, Dst: prodDB, Proto: "tcp", DstPort: 5432}) {
		t.Fatalf("expected engLaptop -> prodDB:5432 to be allowed")
	}
	if EvaluateInboundACL(dbRules, labnet.IPPacket{Src: engLaptop, Dst: prodDB, Proto: "tcp", DstPort: 22}) {
		t.Fatalf("expected engLaptop -> prodDB:22 to be denied")
	}
	if EvaluateInboundACL(dbRules, labnet.IPPacket{Src: internLaptop, Dst: prodDB, Proto: "tcp", DstPort: 5432}) {
		t.Fatalf("expected internLaptop -> prodDB:5432 to be denied")
	}
}

func TestMagicDNSAndSubnetExitRouting(t *testing.T) {
	dns := NewMagicDNS("orca-tail.ts.net")
	dns.Register("prod-db", netip.MustParseAddr("100.64.0.50"))

	ip, ok := dns.Resolve("prod-db")
	if !ok || ip != netip.MustParseAddr("100.64.0.50") {
		t.Fatalf("short MagicDNS lookup failed: %v %v", ip, ok)
	}
	ip2, ok := dns.Resolve("prod-db.orca-tail.ts.net.")
	if !ok || ip2 != ip {
		t.Fatalf("FQDN MagicDNS lookup failed: %v %v", ip2, ok)
	}

	targets := []RouteTarget{
		{PeerName: "exit-sg", Role: "exit-node", AllowedIPs: []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0")}},
		{PeerName: "office-router", Role: "subnet-router", AllowedIPs: []netip.Prefix{netip.MustParsePrefix("192.168.10.0/24")}},
		{PeerName: "prod-db", Role: "direct-peer", AllowedIPs: []netip.Prefix{netip.MustParsePrefix("100.64.0.50/32")}},
	}

	r1, _, err := ResolveTailnetRoute(targets, netip.MustParseAddr("192.168.10.42"))
	if err != nil || r1.Role != "subnet-router" {
		t.Fatalf("expected subnet-router for LAN IP, got %+v (%v)", r1, err)
	}
	r2, _, err := ResolveTailnetRoute(targets, netip.MustParseAddr("1.1.1.1"))
	if err != nil || r2.Role != "exit-node" {
		t.Fatalf("expected exit-node for internet IP, got %+v (%v)", r2, err)
	}
}

func TestTailnetLockBlocksCompromisedCoordInjection(t *testing.T) {
	auth := NewTailnetLockAuthority()
	legitNode := labnet.NewKeyPair()
	rogueNode := labnet.NewKeyPair()

	legitSig := auth.SignNodeKey(legitNode.Pub)

	if err := VerifyPeer(auth.Key.Pub, legitNode.Pub, &legitSig); err != nil {
		t.Fatalf("expected legit signed node to pass Tailnet Lock, got %v", err)
	}

	// Compromised coord server injects rogueNode with no signature (or forged signature)
	if err := VerifyPeer(auth.Key.Pub, rogueNode.Pub, nil); !errors.Is(err, ErrUntrustedNodeKey) {
		t.Fatalf("expected rogue unsigned node to be blocked by Tailnet Lock, got %v", err)
	}
	fakeAuth := NewTailnetLockAuthority()
	forgedSig := fakeAuth.SignNodeKey(rogueNode.Pub)
	if err := VerifyPeer(auth.Key.Pub, rogueNode.Pub, &forgedSig); !errors.Is(err, ErrUntrustedNodeKey) {
		t.Fatalf("expected rogue node signed by untrusted key to be blocked, got %v", err)
	}
}
