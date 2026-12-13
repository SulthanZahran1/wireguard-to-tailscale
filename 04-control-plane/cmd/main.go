package main

import (
	"fmt"
	"net/netip"

	cp "wireguard-to-tailscale/04-control-plane"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 04: Tailscale Control Plane, NetMap & Key Separation ===")

	coord := cp.NewCoordServer()

	aMach, aNode, aDisco := labnet.NewKeyPair(), labnet.NewKeyPair(), labnet.NewKeyPair()
	bMach, bNode, bDisco := labnet.NewKeyPair(), labnet.NewKeyPair(), labnet.NewKeyPair()

	a := coord.Register("alice-laptop", aMach.Pub, aNode.Pub, aDisco.Pub, 1, []netip.AddrPort{netip.MustParseAddrPort("198.51.100.10:41641")})
	b := coord.Register("bob-phone", bMach.Pub, bNode.Pub, bDisco.Pub, 2, []netip.AddrPort{netip.MustParseAddrPort("203.0.113.50:53122")})

	fmt.Printf("Registered %s -> %s (Machine=%s, Node=%s, Disco=%s)\n", a.Name, a.TailscaleIP, a.MachinePub.Short(), a.NodePub.Short(), a.DiscoPub.Short())
	fmt.Printf("Registered %s -> %s (Machine=%s, Node=%s, Disco=%s)\n", b.Name, b.TailscaleIP, b.MachinePub.Short(), b.NodePub.Short(), b.DiscoPub.Short())

	// Rotate Bob's WireGuard NodeKey without re-registering machine or changing IP
	bNode2 := labnet.NewKeyPair()
	_ = coord.RotateNodeKey(bMach.Pub, bNode2.Pub)

	nm, _ := coord.NetMapFor(aMach.Pub)
	fmt.Printf("\nNetMap rev=%d pushed to %s (%s):\n", nm.Revision, nm.Self.Name, nm.Self.TailscaleIP)
	for _, p := range nm.Peers {
		fmt.Printf("  Peer %s: ip=%s nodeKey=%s (rotated!) homeDERP=%d endpoints=%v\n",
			p.Name, p.TailscaleIP, p.NodePub.Short(), p.HomeDERP, p.Endpoints)
	}
	fmt.Println("\nNotice: CoordServer never received any private key -> it cannot decrypt WireGuard payloads.")
}
