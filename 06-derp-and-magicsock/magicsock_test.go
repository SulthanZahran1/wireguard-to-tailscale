package magicsock

import (
	"net/netip"
	"testing"

	"wireguard-to-tailscale/pkg/labnet"
)

func TestDERPImmediateThenUpgradeThenFallback(t *testing.T) {
	derp := NewDERPRelay(1)
	fabric := NewDirectFabric()

	aliceKey := labnet.NewKeyPair()
	bobKey := labnet.NewKeyPair()
	aliceEP := netip.MustParseAddrPort("203.0.113.10:41641")
	bobEP := netip.MustParseAddrPort("198.51.100.20:41641")

	alice := NewMagicSock("alice", aliceKey.Pub, aliceEP, derp, fabric)
	bob := NewMagicSock("bob", bobKey.Pub, bobEP, derp, fabric)

	// 1. Packet 1 works immediately via DERP (zero wait for hole punching)
	p1, err := alice.Send(bobKey.Pub, []byte("wg-pkt-1"))
	if err != nil || p1 != PathDERP {
		t.Fatalf("expected initial packet via DERP, got %v (%v)", p1, err)
	}

	// 2. Disco path upgrade -> upgrades both Alice and Bob to Direct UDP
	if err := alice.StartPathUpgrade(bobKey.Pub); err != nil {
		t.Fatal(err)
	}
	if alice.ActivePath(bobKey.Pub) != PathDirect || bob.ActivePath(aliceKey.Pub) != PathDirect {
		t.Fatalf("expected both peers upgraded to Direct, got alice=%s bob=%s",
			alice.ActivePath(bobKey.Pub), bob.ActivePath(aliceKey.Pub))
	}

	// 3. Packet 2 goes Direct UDP (DERP does not touch it)
	derpBefore := derp.Forwarded
	p2, err := alice.Send(bobKey.Pub, []byte("wg-pkt-2"))
	if err != nil || p2 != PathDirect {
		t.Fatalf("expected packet 2 via DIRECT, got %v (%v)", p2, err)
	}
	if derp.Forwarded != derpBefore {
		t.Fatalf("expected DERP count unchanged on direct packet")
	}

	// 4. Direct path breaks (NAT reboots) -> Packet 3 seamlessly falls back to DERP!
	fabric.BreakDirect(aliceEP, bobEP)
	p3, err := alice.Send(bobKey.Pub, []byte("wg-pkt-3"))
	if err != nil || p3 != PathDERP {
		t.Fatalf("expected fallback to DERP, got %v (%v)", p3, err)
	}
	if len(bob.Received) != 3 {
		t.Fatalf("expected bob to receive all 3 packets without drops, got %d", len(bob.Received))
	}
}
