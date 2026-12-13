package main

import (
	"fmt"
	"net/netip"

	ms "wireguard-to-tailscale/06-derp-and-magicsock"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 06: DERP Relay, Disco & MagicSock Path Upgrading ===")

	derp := ms.NewDERPRelay(1)
	fabric := ms.NewDirectFabric()

	aliceKey := labnet.NewKeyPair()
	bobKey := labnet.NewKeyPair()
	aliceEP := netip.MustParseAddrPort("203.0.113.10:41641")
	bobEP := netip.MustParseAddrPort("198.51.100.20:41641")

	alice := ms.NewMagicSock("alice", aliceKey.Pub, aliceEP, derp, fabric)
	bob := ms.NewMagicSock("bob", bobKey.Pub, bobEP, derp, fabric)

	p1, _ := alice.Send(bobKey.Pub, []byte("[encrypted-wg-frame-1]"))
	fmt.Printf("1) Initial send before hole punch -> path=%s\n", p1)

	_ = alice.StartPathUpgrade(bobKey.Pub)
	fmt.Println("2) Disco upgrade trace:")
	for _, line := range alice.Trace {
		fmt.Println("   ", line)
	}
	for _, line := range bob.Trace {
		fmt.Println("   ", line)
	}

	p2, _ := alice.Send(bobKey.Pub, []byte("[encrypted-wg-frame-2]"))
	fmt.Printf("3) Send after Disco upgrade       -> path=%s\n", p2)

	fabric.BreakDirect(aliceEP, bobEP)
	p3, _ := alice.Send(bobKey.Pub, []byte("[encrypted-wg-frame-3]"))
	fmt.Printf("4) Send after NAT pinhole expires -> path=%s (seamless fallback!)\n", p3)

	fmt.Printf("\nBob received %d/3 WireGuard frames without ever restarting the WireGuard session.\n", len(bob.Received))
}
