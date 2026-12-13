package wgwall

import (
	"net/netip"
	"testing"

	"wireguard-to-tailscale/pkg/labnet"
)

func TestRawMeshScalingAndNATStalemate(t *testing.T) {
	nodes := []NodeSpec{
		{Name: "vps-hub", OverlayIP: netip.MustParseAddr("10.0.0.1"), Keys: labnet.NewKeyPair(), PublicEP: netip.MustParseAddrPort("203.0.113.10:51820")},
		{Name: "laptop", OverlayIP: netip.MustParseAddr("10.0.0.2"), Keys: labnet.NewKeyPair(), BehindNAT: true},
		{Name: "phone", OverlayIP: netip.MustParseAddr("10.0.0.3"), Keys: labnet.NewKeyPair(), BehindNAT: true},
		{Name: "home-nas", OverlayIP: netip.MustParseAddr("10.0.0.4"), Keys: labnet.NewKeyPair(), BehindNAT: true},
	}

	stats := AnalyzeMesh(nodes)
	if stats.TotalPeerStanzas != 12 {
		t.Fatalf("expected 4*3=12 peer stanzas, got %d", stats.TotalPeerStanzas)
	}
	// 3 NAT-ed nodes -> C(3,2) = 3 unreachable direct pairs
	if stats.UnreachablePairs != 3 {
		t.Fatalf("expected 3 unreachable NAT-to-NAT pairs, got %d", stats.UnreachablePairs)
	}

	if ok, _ := CanInitiateRawWG(nodes[1], nodes[0]); !ok {
		t.Fatalf("laptop should be able to initiate to public vps-hub")
	}
	if ok, _ := CanInitiateRawWG(nodes[1], nodes[2]); ok {
		t.Fatalf("laptop should NOT be able to initiate directly to NAT-ed phone in raw WG")
	}
}
