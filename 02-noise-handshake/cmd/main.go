package main

import (
	"fmt"
	"net/netip"

	noise "wireguard-to-tailscale/02-noise-handshake"
	"wireguard-to-tailscale/pkg/labnet"
)

func main() {
	fmt.Println("=== Lab 02: WireGuard Noise_IK Handshake, Replay & Roaming ===")

	aliceKP := labnet.NewKeyPair()
	bobKP := labnet.NewKeyPair()
	alice := noise.NewNode("alice", aliceKP)
	bob := noise.NewNode("bob", bobKP)

	aliceWiFi := netip.MustParseAddrPort("198.51.100.10:51820")
	alice5G := netip.MustParseAddrPort("203.0.113.77:41234")
	bobAddr := netip.MustParseAddrPort("192.0.2.5:51820")

	alice.AddPeer("bob", bobKP.Pub, bobAddr)
	bob.AddPeer("alice", aliceKP.Pub, aliceWiFi)

	initMsg, _ := alice.Initiate(bobKP.Pub)
	fmt.Printf("1) Alice -> Bob: HandshakeInit (senderIdx=%d, eph=%s, staticPub=ENCRYPTED)\n",
		initMsg.SenderIndex, initMsg.UnencryptedEphPub.Short())

	respMsg, _, err := bob.HandleInit(aliceWiFi, initMsg)
	if err != nil {
		panic(err)
	}
	fmt.Printf("2) Bob -> Alice: HandshakeResp (senderIdx=%d, receiverIdx=%d, eph=%s)\n",
		respMsg.SenderIndex, respMsg.ReceiverIndex, respMsg.UnencryptedEphPub.Short())

	aliceSess, err := alice.HandleResp(bobAddr, respMsg)
	if err != nil {
		panic(err)
	}
	fmt.Println("   1-RTT handshake complete! Transport keys derived.")

	msg1 := alice.Seal(aliceSess, []byte("GET /health"))
	pt, _, roamed, _ := bob.Open(aliceWiFi, msg1)
	fmt.Printf("3) Transport counter=%d from %s -> decrypted=%q (roamed=%v)\n", msg1.Counter, aliceWiFi, pt, roamed)

	if _, _, _, err := bob.Open(aliceWiFi, msg1); err != nil {
		fmt.Printf("4) Replay of counter=%d -> %v\n", msg1.Counter, err)
	}

	msg2 := alice.Seal(aliceSess, []byte("still connected on 5G"))
	pt2, _, roamed2, _ := bob.Open(alice5G, msg2)
	fmt.Printf("5) Roaming packet counter=%d from %s -> decrypted=%q (roamed=%v, newEndpoint=%s)\n",
		msg2.Counter, alice5G, pt2, roamed2, bob.PeerEndpoint(aliceKP.Pub))
}
