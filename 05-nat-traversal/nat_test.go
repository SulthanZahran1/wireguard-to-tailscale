package nattrav

import (
	"net/netip"
	"testing"
)

func TestSimultaneousPunchEasyVsHard(t *testing.T) {
	stun := netip.MustParseAddrPort("198.51.100.254:3478")
	intA := netip.MustParseAddrPort("192.168.1.10:41641")
	intB := netip.MustParseAddrPort("10.0.0.20:41641")

	// Easy <-> Easy succeeds on the first simultaneous punch
	easyA := NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), EIM, 1)
	easyB := NewNATBox("home-B", netip.MustParseAddr("203.0.113.2"), EIM, 2)
	resEE := SimultaneousPunch(easyA, intA, easyB, intB, stun)
	if !resEE.Succeeded {
		t.Fatalf("expected Easy<->Easy to succeed, got: %s", resEE.Reason)
	}

	// Easy <-> Hard fails naive 1-to-1 punch because Hard maps peer-bound traffic to a different port than STUN saw
	easyA2 := NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), EIM, 3)
	hardB := NewNATBox("corp-B", netip.MustParseAddr("203.0.113.9"), EDM, 4)
	resEH := SimultaneousPunch(easyA2, intA, hardB, intB, stun)
	if resEH.Succeeded {
		t.Fatalf("expected naive Easy<->Hard 1-to-1 punch to fail, got: %s", resEH.Reason)
	}

	// Birthday paradox punch punches through Easy <-> Hard!
	easyA3 := NewNATBox("home-A", netip.MustParseAddr("203.0.113.1"), EIM, 5)
	hardB2 := NewNATBox("corp-B", netip.MustParseAddr("203.0.113.9"), EDM, 6)
	resBday := BirthdayPunch(easyA3, intA, hardB2, intB, 512, 512, 7)
	if !resBday.Succeeded {
		t.Fatalf("expected Easy<->Hard birthday punch to succeed, got: %s", resBday.Reason)
	}
}
