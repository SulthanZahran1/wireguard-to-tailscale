package tailnet

import (
	"crypto/ed25519"
	"errors"
	"fmt"
	"net/netip"
	"slices"
	"strings"

	"wireguard-to-tailscale/pkg/labnet"
)

// --- 1. Receiver-Enforced ACL Packet Filter ---

// FilterRule is compiled by the control plane from high-level Tailnet ACLs
// and shipped inside each destination node's NetMap. Enforcement happens on the RECEIVER.
type FilterRule struct {
	AllowedSrcIPs []netip.Prefix
	Proto         string // "tcp", "udp", "icmp", "*"
	DstPorts      []uint16 // empty means any port
}

// EvaluateInboundACL returns true if the receiving node's NetMap PacketFilter allows pkt.
func EvaluateInboundACL(rules []FilterRule, pkt labnet.IPPacket) bool {
	for _, r := range rules {
		if r.Proto != "*" && r.Proto != pkt.Proto {
			continue
		}
		if len(r.DstPorts) > 0 && !slices.Contains(r.DstPorts, pkt.DstPort) {
			continue
		}
		for _, pref := range r.AllowedSrcIPs {
			if pref.Contains(pkt.Src) {
				return true
			}
		}
	}
	return false
}

// --- 2. MagicDNS ---

type MagicDNS struct {
	TailnetSuffix string // e.g. "tail1234.ts.net"
	records       map[string]netip.Addr
}

func NewMagicDNS(suffix string) *MagicDNS {
	return &MagicDNS{
		TailnetSuffix: strings.TrimPrefix(suffix, "."),
		records:       make(map[string]netip.Addr),
	}
}

func (m *MagicDNS) Register(shortName string, ip netip.Addr) {
	m.records[strings.ToLower(shortName)] = ip
}

func (m *MagicDNS) Resolve(query string) (netip.Addr, bool) {
	q := strings.ToLower(strings.TrimSuffix(query, "."))
	q = strings.TrimSuffix(q, "."+m.TailnetSuffix)
	ip, ok := m.records[q]
	return ip, ok
}

// --- 3. Subnet Routers & Exit Nodes (just AllowedIPs + forwarding!) ---

type RouteTarget struct {
	PeerName   string
	Role       string // "direct-peer", "subnet-router", "exit-node"
	AllowedIPs []netip.Prefix
}

func ResolveTailnetRoute(targets []RouteTarget, dst netip.Addr) (RouteTarget, netip.Prefix, error) {
	var (
		bestTarget RouteTarget
		bestPref   netip.Prefix
		bestBits   = -1
	)
	for _, t := range targets {
		for _, p := range t.AllowedIPs {
			if p.Contains(dst) && p.Bits() > bestBits {
				bestBits = p.Bits()
				bestPref = p
				bestTarget = t
			}
		}
	}
	if bestBits < 0 {
		return RouteTarget{}, netip.Prefix{}, fmt.Errorf("no tailnet route for %s", dst)
	}
	return bestTarget, bestPref, nil
}

// --- 4. Tailnet Lock (Zero-Trust against a compromised Coordination Server) ---

var ErrUntrustedNodeKey = errors.New("tailnet lock: node key not signed by a trusted signing authority")

// NodeKeySignature is a cryptographic attestation signed by a user-controlled Tailnet Lock key.
type NodeKeySignature struct {
	NodePub   labnet.Key32
	Signature []byte
}

// TailnetLockAuthority signs legitimate node keys out-of-band from the coordination server.
type TailnetLockAuthority struct {
	Key labnet.SignKeyPair
}

func NewTailnetLockAuthority() *TailnetLockAuthority {
	return &TailnetLockAuthority{Key: labnet.NewSignKeyPair()}
}

func (a *TailnetLockAuthority) SignNodeKey(nodePub labnet.Key32) NodeKeySignature {
	sig := ed25519.Sign(a.Key.Priv, nodePub[:])
	return NodeKeySignature{NodePub: nodePub, Signature: sig}
}

// VerifyPeer verifies that a peer sent by the coordination server in a NetMap
// actually holds a valid Tailnet Lock signature. Without this, a compromised coord server
// could silently inject an attacker's WireGuard key into your NetMap!
func VerifyPeer(trustedAuthorityPub ed25519.PublicKey, nodePub labnet.Key32, sig *NodeKeySignature) error {
	if sig == nil || sig.NodePub != nodePub {
		return ErrUntrustedNodeKey
	}
	if !ed25519.Verify(trustedAuthorityPub, nodePub[:], sig.Signature) {
		return ErrUntrustedNodeKey
	}
	return nil
}
