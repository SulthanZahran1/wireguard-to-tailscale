package main

import (
	"fmt"
	"net/netip"

	wgwall "wireguard-to-tailscale/03-wireguard-wall"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 03: The Raw WireGuard Operations & NAT Wall ===")

	nodes := []wgwall.NodeSpec{
		{Name: "vps-hub", OverlayIP: netip.MustParseAddr("10.0.0.1"), Keys: labnet.NewKeyPair(), PublicEP: netip.MustParseAddrPort("203.0.113.10:51820")},
		{Name: "laptop", OverlayIP: netip.MustParseAddr("10.0.0.2"), Keys: labnet.NewKeyPair(), BehindNAT: true},
		{Name: "phone", OverlayIP: netip.MustParseAddr("10.0.0.3"), Keys: labnet.NewKeyPair(), BehindNAT: true},
		{Name: "home-nas", OverlayIP: netip.MustParseAddr("10.0.0.4"), Keys: labnet.NewKeyPair(), BehindNAT: true},
	}

	for _, count := range []int{4, 20, 100} {
		fmt.Printf("Full mesh with N=%3d nodes -> %5d peer stanzas (adding 1 node edits %d configs)\n",
			count, count*(count-1), count)
	}

	stats := wgwall.AnalyzeMesh(nodes)
	fmt.Printf("\nOur 4-node fleet: %d peer stanzas, %d NAT-to-NAT pairs stuck in stalemate.\n",
		stats.TotalPeerStanzas, stats.UnreachablePairs)

	ok, reason := wgwall.CanInitiateRawWG(nodes[1], nodes[2])
	fmt.Printf("Direct laptop -> phone in raw WG: ok=%v (%s)\n", ok, reason)

	cfgs := wgwall.RenderConfigs(nodes)
	fmt.Println("\n--- Generated wg0.conf for laptop ---")
	fmt.Println(cfgs["laptop"])
}
