package main

import (
	"fmt"
	"net/netip"

	tn "wireguard-to-tailscale/07-tailnet-features"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 07: ACLs, MagicDNS, Subnet Routers, Exit Nodes & Tailnet Lock ===")

	// MagicDNS
	dns := tn.NewMagicDNS("example.ts.net")
	dns.Register("prod-db", netip.MustParseAddr("100.64.0.50"))
	dbIP, _ := dns.Resolve("prod-db")
	fmt.Printf("1) MagicDNS: prod-db -> %s\n", dbIP)

	// Receiver-enforced ACLs
	engIP := netip.MustParseAddr("100.64.0.10")
	rules := []tn.FilterRule{{
		AllowedSrcIPs: []netip.Prefix{netip.PrefixFrom(engIP, 32)},
		Proto:         "tcp",
		DstPorts:      []uint16{5432},
	}}
	pOK := labnet.IPPacket{Src: engIP, Dst: dbIP, Proto: "tcp", DstPort: 5432}
	pDeny := labnet.IPPacket{Src: engIP, Dst: dbIP, Proto: "tcp", DstPort: 22}
	fmt.Printf("2) Receiver ACL on prod-db: %s -> allow=%v\n", pOK, tn.EvaluateInboundACL(rules, pOK))
	fmt.Printf("                            %s -> allow=%v\n", pDeny, tn.EvaluateInboundACL(rules, pDeny))

	// Subnet Router & Exit Node
	targets := []tn.RouteTarget{
		{PeerName: "exit-sg", Role: "exit-node", AllowedIPs: []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0")}},
		{PeerName: "office-gw", Role: "subnet-router", AllowedIPs: []netip.Prefix{netip.MustParsePrefix("192.168.10.0/24")}},
	}
	for _, dst := range []string{"192.168.10.42", "1.1.1.1"} {
		t, pref, _ := tn.ResolveTailnetRoute(targets, netip.MustParseAddr(dst))
		fmt.Printf("3) Route %s -> %s (%s via %s)\n", dst, t.PeerName, t.Role, pref)
	}

	// Tailnet Lock
	auth := tn.NewTailnetLockAuthority()
	legit := labnet.NewKeyPair()
	rogue := labnet.NewKeyPair()
	sig := auth.SignNodeKey(legit.Pub)
	fmt.Printf("4) Tailnet Lock verify legit peer (%s): err=%v\n", legit.Pub.Short(), tn.VerifyPeer(auth.Key.Pub, legit.Pub, &sig))
	fmt.Printf("   Tailnet Lock verify rogue peer (%s): err=%v\n", rogue.Pub.Short(), tn.VerifyPeer(auth.Key.Pub, rogue.Pub, nil))
}
