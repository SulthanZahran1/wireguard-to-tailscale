package main

import (
	"fmt"
	"net/netip"

	cryptokey "wireguard-to-tailscale/01-cryptokey-routing"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 01: WireGuard Cryptokey Routing ===")

	r := cryptokey.NewRouter()
	alice := labnet.NewKeyPair()
	gw := labnet.NewKeyPair()
	exit := labnet.NewKeyPair()

	_ = r.AddPeer(cryptokey.Peer{Name: "exit-node", PublicKey: exit.Pub, AllowedIPs: []netip.Prefix{netip.MustParsePrefix("0.0.0.0/0")}})
	_ = r.AddPeer(cryptokey.Peer{Name: "office-gw", PublicKey: gw.Pub, AllowedIPs: []netip.Prefix{netip.MustParsePrefix("10.20.0.0/16")}})
	_ = r.AddPeer(cryptokey.Peer{Name: "alice", PublicKey: alice.Pub, AllowedIPs: []netip.Prefix{netip.MustParsePrefix("10.20.1.5/32")}})

	outbound := []labnet.IPPacket{
		{Src: netip.MustParseAddr("10.20.0.1"), Dst: netip.MustParseAddr("10.20.1.5"), Proto: "tcp", DstPort: 22, Payload: []byte("ssh")},
		{Src: netip.MustParseAddr("10.20.0.1"), Dst: netip.MustParseAddr("10.20.4.10"), Proto: "tcp", DstPort: 80, Payload: []byte("http")},
		{Src: netip.MustParseAddr("10.20.0.1"), Dst: netip.MustParseAddr("8.8.8.8"), Proto: "udp", DstPort: 53, Payload: []byte("dns")},
	}
	fmt.Println("\n[Outbound LPM Routing]")
	for _, pkt := range outbound {
		peer, pref, err := r.RouteOutbound(pkt)
		if err != nil {
			fmt.Printf("  DROP %s -> %v\n", pkt, err)
			continue
		}
		fmt.Printf("  SEND %s -> peer=%s (key=%s, matched=%s)\n", pkt, peer.Name, peer.PublicKey.Short(), pref)
	}

	fmt.Println("\n[Inbound Cryptokey Reverse-Path Check]")
	inbound := []struct {
		as  string
		key labnet.Key32
		pkt labnet.IPPacket
	}{
		{"alice", alice.Pub, labnet.IPPacket{Src: netip.MustParseAddr("10.20.1.5"), Dst: netip.MustParseAddr("10.20.0.1"), Proto: "icmp", Payload: []byte("ping")}},
		{"office-gw (spoofing alice!)", gw.Pub, labnet.IPPacket{Src: netip.MustParseAddr("10.20.1.5"), Dst: netip.MustParseAddr("10.20.0.1"), Proto: "icmp", Payload: []byte("spoof")}},
		{"office-gw (legit LAN host)", gw.Pub, labnet.IPPacket{Src: netip.MustParseAddr("10.20.4.10"), Dst: netip.MustParseAddr("10.20.0.1"), Proto: "icmp", Payload: []byte("pong")}},
	}
	for _, tc := range inbound {
		err := r.ValidateInbound(tc.key, tc.pkt)
		if err != nil {
			fmt.Printf("  DROP [auth=%s] %s -> %v\n", tc.as, tc.pkt, err)
		} else {
			fmt.Printf("  ACCEPT [auth=%s] %s\n", tc.as, tc.pkt)
		}
	}
}
