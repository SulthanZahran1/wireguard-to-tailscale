package controlplane

import (
	"net/netip"
	"testing"

	"wireguard-to-tailscale/pkg/labnet"
)

func TestControlPlaneLifecycleAndKeySeparation(t *testing.T) {
	coord := NewCoordServer()

	aliceMach, aliceNode, aliceDisco := labnet.NewKeyPair(), labnet.NewKeyPair(), labnet.NewKeyPair()
	bobMach, bobNode, bobDisco := labnet.NewKeyPair(), labnet.NewKeyPair(), labnet.NewKeyPair()
	charlieMach, charlieNode, charlieDisco := labnet.NewKeyPair(), labnet.NewKeyPair(), labnet.NewKeyPair()

	a := coord.Register("alice", aliceMach.Pub, aliceNode.Pub, aliceDisco.Pub, 1, []netip.AddrPort{netip.MustParseAddrPort("198.51.100.1:41641")})
	b := coord.Register("bob", bobMach.Pub, bobNode.Pub, bobDisco.Pub, 2, []netip.AddrPort{netip.MustParseAddrPort("203.0.113.2:41641")})
	c := coord.Register("charlie", charlieMach.Pub, charlieNode.Pub, charlieDisco.Pub, 1, nil)

	cgnat := netip.MustParsePrefix("100.64.0.0/10")
	for _, info := range []PeerInfo{a, b, c} {
		if !cgnat.Contains(info.TailscaleIP) {
			t.Fatalf("expected IP in 100.64.0.0/10, got %s", info.TailscaleIP)
		}
	}

	// Rotate Bob's WireGuard NodeKey -> Bob keeps his MachineKey & 100.64.x.y IP,
	// and Alice automatically receives Bob's new NodePub in the next NetMap.
	newBobNode := labnet.NewKeyPair()
	if err := coord.RotateNodeKey(bobMach.Pub, newBobNode.Pub); err != nil {
		t.Fatal(err)
	}
	nmAlice, err := coord.NetMapFor(aliceMach.Pub)
	if err != nil {
		t.Fatal(err)
	}
	if len(nmAlice.Peers) != 2 {
		t.Fatalf("expected 2 peers for alice, got %d", len(nmAlice.Peers))
	}
	if nmAlice.Peers[0].NodePub != newBobNode.Pub || nmAlice.Peers[0].TailscaleIP != b.TailscaleIP {
		t.Fatalf("expected rotated NodePub with stable IP, got %+v", nmAlice.Peers[0])
	}

	// Revoke Charlie -> disappears from Alice's NetMap automatically (O(1) control action vs O(N) manual edits)
	if err := coord.Revoke(charlieMach.Pub); err != nil {
		t.Fatal(err)
	}
	nmAlice2, _ := coord.NetMapFor(aliceMach.Pub)
	if len(nmAlice2.Peers) != 1 || nmAlice2.Peers[0].Name != "bob" {
		t.Fatalf("expected only bob after revoking charlie, got %+v", nmAlice2.Peers)
	}
}
