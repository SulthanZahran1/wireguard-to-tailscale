package main

import (
	"fmt"
	"net/netip"

	nattrav "wireguard-to-tailscale/05-nat-traversal"
)

func main() {
	fmt.Println("=== Lab 05: NAT Behavior, STUN, Hole Punching & Birthday Paradox ===")

	stun := netip.MustParseAddrPort("198.51.100.254:3478")
	intA := netip.MustParseAddrPort("192.168.1.10:41641")
	intB := netip.MustParseAddrPort("10.0.0.20:41641")

	// Case 1: Easy <-> Easy
	r1 := nattrav.SimultaneousPunch(
		nattrav.NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), nattrav.EIM, 10), intA,
		nattrav.NewNATBox("home-B", netip.MustParseAddr("203.0.113.2"), nattrav.EIM, 20), intB,
		stun,
	)
	fmt.Printf("1) Easy <-> Easy (naive punch):     ok=%-5v | %s\n", r1.Succeeded, r1.Reason)

	// Case 2: Easy <-> Hard (naive)
	r2 := nattrav.SimultaneousPunch(
		nattrav.NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), nattrav.EIM, 30), intA,
		nattrav.NewNATBox("corp-B", netip.MustParseAddr("203.0.113.9"), nattrav.EDM, 40), intB,
		stun,
	)
	fmt.Printf("2) Easy <-> Hard (naive punch):     ok=%-5v | %s\n", r2.Succeeded, r2.Reason)

	// Case 3: Easy <-> Hard (birthday paradox)
	r3 := nattrav.BirthdayPunch(
		nattrav.NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), nattrav.EIM, 50), intA,
		nattrav.NewNATBox("corp-B", netip.MustParseAddr("203.0.113.9"), nattrav.EDM, 60), intB,
		512, 512, 70,
	)
	fmt.Printf("3) Easy <-> Hard (birthday punch):  ok=%-5v | %s\n", r3.Succeeded, r3.Reason)

	// Case 4: Hard <-> Hard (naive) -> fails; needs DERP relay!
	r4 := nattrav.SimultaneousPunch(
		nattrav.NewNATBox("corp-A", netip.MustParseAddr("203.0.113.8"), nattrav.EDM, 80), intA,
		nattrav.NewNATBox("corp-B", netip.MustParseAddr("203.0.113.9"), nattrav.EDM, 90), intB,
		stun,
	)
	fmt.Printf("4) Hard <-> Hard (naive punch):     ok=%-5v | %s\n", r4.Succeeded, r4.Reason)
}
