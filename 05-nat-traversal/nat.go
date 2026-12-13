package nattrav

import (
	"fmt"
	"math/rand/v2"
	"net/netip"
)

// MappingBehavior models RFC 4787 NAT port allocation behavior.
type MappingBehavior int

const (
	// EIM = Endpoint-Independent Mapping ("Easy NAT" / Cone NAT):
	// internal (srcIP:srcPort) always maps to ONE external port regardless of destination.
	EIM MappingBehavior = iota
	// EDM = Endpoint-Dependent Mapping ("Hard NAT" / Symmetric NAT):
	// each distinct destination (dstIP:dstPort) allocates a DIFFERENT external port.
	EDM
)

func (m MappingBehavior) String() string {
	if m == EIM {
		return "Easy-NAT(EIM)"
	}
	return "Hard-NAT(EDM)"
}

// NATBox models a stateful home/corporate NAT router with address-and-port-dependent filtering.
type NATBox struct {
	Name      string
	PublicIP  netip.Addr
	Mode      MappingBehavior
	nextPort  uint16
	rng       *rand.Rand
	useRandom bool

	// EIM: internal -> external port
	eimMap map[netip.AddrPort]uint16
	// EDM: (internal, dst) -> external port
	edmMap map[flowKey]uint16
	// Stateful firewall pinholes: (externalPort, allowedRemoteDst) -> internalAddr
	pinholes map[pinholeKey]netip.AddrPort
}

type flowKey struct {
	internal netip.AddrPort
	dst      netip.AddrPort
}

type pinholeKey struct {
	extPort uint16
	remote  netip.AddrPort
}

func NewNATBox(name string, publicIP netip.Addr, mode MappingBehavior, seed uint64) *NATBox {
	return &NATBox{
		Name:      name,
		PublicIP:  publicIP,
		Mode:      mode,
		nextPort:  40000,
		rng:       rand.New(rand.NewPCG(seed, seed^0x9e3779b9)),
		useRandom: seed != 0,
		eimMap:    make(map[netip.AddrPort]uint16),
		edmMap:    make(map[flowKey]uint16),
		pinholes:  make(map[pinholeKey]netip.AddrPort),
	}
}

func (n *NATBox) allocPort() uint16 {
	if n.useRandom {
		return uint16(1024 + n.rng.IntN(64511))
	}
	p := n.nextPort
	n.nextPort++
	return p
}

// SendOutbound translates an internal packet leaving the LAN toward dst and opens a stateful pinhole.
func (n *NATBox) SendOutbound(internal, dst netip.AddrPort) netip.AddrPort {
	var extPort uint16
	if n.Mode == EIM {
		var ok bool
		if extPort, ok = n.eimMap[internal]; !ok {
			extPort = n.allocPort()
			n.eimMap[internal] = extPort
		}
	} else {
		fk := flowKey{internal: internal, dst: dst}
		var ok bool
		if extPort, ok = n.edmMap[fk]; !ok {
			extPort = n.allocPort()
			n.edmMap[fk] = extPort
		}
	}
	// Stateful firewall opens pinhole allowing replies specifically from dst to extPort
	n.pinholes[pinholeKey{extPort: extPort, remote: dst}] = internal
	return netip.AddrPortFrom(n.PublicIP, extPort)
}

// ReceiveInbound checks whether an inbound UDP packet from remote -> extDst passes the NAT firewall.
func (n *NATBox) ReceiveInbound(remote, extDst netip.AddrPort) (internal netip.AddrPort, allowed bool) {
	if extDst.Addr() != n.PublicIP {
		return netip.AddrPort{}, false
	}
	in, ok := n.pinholes[pinholeKey{extPort: extDst.Port(), remote: remote}]
	return in, ok
}

// STUNQuery returns the public reflexive address observed by a STUN server.
func STUNQuery(nat *NATBox, internal, stunAddr netip.AddrPort) netip.AddrPort {
	return nat.SendOutbound(internal, stunAddr)
}

// PunchResult records the outcome of a direct UDP hole punch attempt.
type PunchResult struct {
	Succeeded bool
	AExternal netip.AddrPort
	BExternal netip.AddrPort
	Packets   int
	Reason    string
}

// SimultaneousPunch simulates standard 1-to-1 STUN-assisted UDP hole punching between two NATs.
func SimultaneousPunch(natA *NATBox, intA netip.AddrPort, natB *NATBox, intB netip.AddrPort, stunAddr netip.AddrPort) PunchResult {
	// 1. Both sides discover their reflexive address via STUN and exchange it via Coord/DERP.
	stunA := STUNQuery(natA, intA, stunAddr)
	stunB := STUNQuery(natB, intB, stunAddr)

	// 2. Both sides simultaneously send a UDP probe toward the peer's STUN endpoint.
	//    Packet 1 from each side opens the local NAT pinhole (even if dropped at the remote NAT!).
	srcA := natA.SendOutbound(intA, stunB)
	srcB := natB.SendOutbound(intB, stunA)

	// 3. Check if A's packet reaches B and B's packet reaches A now that both pinholes exist.
	_, aToB := natB.ReceiveInbound(srcA, stunB)
	_, bToA := natA.ReceiveInbound(srcB, stunA)

	if aToB && bToA {
		return PunchResult{
			Succeeded: true,
			AExternal: srcA,
			BExternal: srcB,
			Packets:   2,
			Reason:    fmt.Sprintf("both pinholes matched (%s <-> %s)", srcA, srcB),
		}
	}
	return PunchResult{
		Succeeded: false,
		AExternal: srcA,
		BExternal: srcB,
		Packets:   2,
		Reason:    fmt.Sprintf("port mismatch: STUN saw %s & %s, but peer-bound flows mapped to %s & %s (aToB=%v, bToA=%v)", stunA, stunB, srcA, srcB, aToB, bToA),
	}
}

// BirthdayPunch models Tailscale's Easy<->Hard NAT traversal trick:
//   1. Easy NAT side sends `easySprays` probes from its single socket to random ports on Hard's public IP.
//      Because Easy is EIM, every probe leaves from `easyPub`, opening `easySprays` pinholes on Easy NAT.
//   2. Hard NAT side sends probes from `hardSockets` distinct sockets to `easyPub`.
//      Each allocates a random external port on Hard NAT and opens a pinhole for `easyPub`.
// By the birthday paradox over 64,511 ephemeral ports, ~512 x ~512 collides with >98% probability.
func BirthdayPunch(easyNAT *NATBox, easyInt netip.AddrPort, hardNAT *NATBox, hardInt netip.AddrPort, easySprays, hardSockets int, seed uint64) PunchResult {
	return birthdayEasyHard(easyNAT, easyInt, hardNAT, hardInt, easySprays, hardSockets, seed)
}

func birthdayEasyHard(easyNAT *NATBox, easyInt netip.AddrPort, hardNAT *NATBox, hardInt netip.AddrPort, easySprays, hardSockets int, seed uint64) PunchResult {
	rng := rand.New(rand.NewPCG(seed, seed+42))
	stun := netip.MustParseAddrPort("198.51.100.254:3478")
	easyPub := STUNQuery(easyNAT, easyInt, stun)

	// 1. Easy NAT side sends `easySprays` probes from its SINGLE socket to random ports on Hard's PublicIP.
	//    Because Easy is EIM, every probe leaves from `easyPub`, opening `easySprays` pinholes on Easy NAT.
	for range easySprays {
		guessPort := uint16(1024 + rng.IntN(64511))
		_ = easyNAT.SendOutbound(easyInt, netip.AddrPortFrom(hardNAT.PublicIP, guessPort))
	}

	// 2. Hard NAT side sends probes from `hardSockets` distinct sockets to `easyPub`.
	//    Each allocates a random external port on Hard NAT and opens a pinhole for `easyPub`.
	for i := range hardSockets {
		localHard := netip.AddrPortFrom(hardInt.Addr(), uint16(30000+i))
		extHard := hardNAT.SendOutbound(localHard, easyPub)
		if _, ok := easyNAT.ReceiveInbound(extHard, easyPub); ok {
			// Now Easy replies to extHard — check Hard's pinhole!
			if _, okBack := hardNAT.ReceiveInbound(easyPub, extHard); okBack {
				return PunchResult{
					Succeeded: true,
					AExternal: easyPub,
					BExternal: extHard,
					Packets:   easySprays + i + 1,
					Reason:    fmt.Sprintf("birthday collision on hard port %d after %d hard probes (easy sprayed %d)", extHard.Port(), i+1, easySprays),
				}
			}
		}
	}
	return PunchResult{
		Succeeded: false,
		Packets:   easySprays + hardSockets,
		Reason:    fmt.Sprintf("no birthday collision in %d x %d probes", easySprays, hardSockets),
	}
}
