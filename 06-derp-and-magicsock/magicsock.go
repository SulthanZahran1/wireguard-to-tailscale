package magicsock

import (
	"errors"
	"fmt"
	"net/netip"

	"wireguard-to-tailscale/pkg/labnet"
)

type PathKind string

const (
	PathDERP   PathKind = "DERP(TCP/443)"
	PathDirect PathKind = "DIRECT(UDP)"
)

// Envelope represents an encrypted WireGuard payload or a Disco control message.
type Envelope struct {
	FromNode labnet.Key32
	ToNode   labnet.Key32
	IsDisco  bool
	Disco    *DiscoMsg
	Payload  []byte // opaque WireGuard ciphertext; DERP cannot read it
}

type DiscoType string

const (
	DiscoCallMeMaybe DiscoType = "CallMeMaybe"
	DiscoPing        DiscoType = "Ping"
	DiscoPong        DiscoType = "Pong"
)

type DiscoMsg struct {
	Type       DiscoType
	TxID       string
	Candidates []netip.AddrPort
	SrcAddr    netip.AddrPort // filled in on Pong so sender knows which endpoint worked
}

// DERPRelay is a dumb encrypted packet forwarder keyed by Node public key.
// It runs over HTTPS/TCP:443 in real Tailscale so corporate firewalls rarely block it.
type DERPRelay struct {
	RegionID  int
	clients   map[labnet.Key32]*MagicSock
	Forwarded int
}

func NewDERPRelay(regionID int) *DERPRelay {
	return &DERPRelay{
		RegionID: regionID,
		clients:  make(map[labnet.Key32]*MagicSock),
	}
}

func (d *DERPRelay) Connect(ms *MagicSock) {
	d.clients[ms.NodePub] = ms
}

func (d *DERPRelay) Relay(env Envelope) error {
	dst, ok := d.clients[env.ToNode]
	if !ok {
		return errors.New("destination node not connected to DERP")
	}
	d.Forwarded++
	dst.onReceive(PathDERP, netip.AddrPort{}, env)
	return nil
}

// DirectFabric simulates a UDP internet where direct connectivity can be toggled (e.g. NAT pinhole open/closed).
type DirectFabric struct {
	peers         map[netip.AddrPort]*MagicSock
	PinholeOpen   map[[2]netip.AddrPort]bool
	DirectPackets int
}

func NewDirectFabric() *DirectFabric {
	return &DirectFabric{
		peers:       make(map[netip.AddrPort]*MagicSock),
		PinholeOpen: make(map[[2]netip.AddrPort]bool),
	}
}

func (f *DirectFabric) Attach(ep netip.AddrPort, ms *MagicSock) {
	f.peers[ep] = ms
}

// SendUDP sends a UDP datagram. Sending opens the local outbound pinhole (src -> dst)
// and delivers ONLY if the remote side has already opened the reverse pinhole (dst -> src).
func (f *DirectFabric) SendUDP(src, dst netip.AddrPort, env Envelope) bool {
	f.PinholeOpen[[2]netip.AddrPort{src, dst}] = true
	if !f.PinholeOpen[[2]netip.AddrPort{dst, src}] {
		return false // dropped by remote NAT firewall
	}
	target, ok := f.peers[dst]
	if !ok {
		return false
	}
	f.DirectPackets++
	target.onReceive(PathDirect, src, env)
	return true
}

// BreakDirect simulates a NAT reboot or Wi-Fi/5G switch that invalidates the direct UDP path.
func (f *DirectFabric) BreakDirect(a, b netip.AddrPort) {
	delete(f.PinholeOpen, [2]netip.AddrPort{a, b})
	delete(f.PinholeOpen, [2]netip.AddrPort{b, a})
}

// ReceivedLog records what arrived at a node and which path carried it.
type ReceivedLog struct {
	From    labnet.Key32
	Path    PathKind
	Payload string
}

// MagicSock implements Tailscale's path-selection layer underneath WireGuard:
//   - Starts sending immediately over DERP (zero connection stall)
//   - Exchanges Disco CallMeMaybe / Ping / Pong to discover a direct UDP path
//   - Upgrades seamlessly to PathDirect once Pong confirms bidirectional reachability
//   - Falls back to PathDERP if the direct path breaks
type MagicSock struct {
	Name       string
	NodePub    labnet.Key32
	PublicEP   netip.AddrPort
	DERP       *DERPRelay
	Fabric     *DirectFabric
	bestPath   map[labnet.Key32]netip.AddrPort // empty = use DERP
	Received   []ReceivedLog
	Trace      []string
}

func NewMagicSock(name string, nodePub labnet.Key32, ep netip.AddrPort, derp *DERPRelay, fabric *DirectFabric) *MagicSock {
	ms := &MagicSock{
		Name:     name,
		NodePub:  nodePub,
		PublicEP: ep,
		DERP:     derp,
		Fabric:   fabric,
		bestPath: make(map[labnet.Key32]netip.AddrPort),
	}
	derp.Connect(ms)
	fabric.Attach(ep, ms)
	return ms
}

func (m *MagicSock) ActivePath(peer labnet.Key32) PathKind {
	if ep, ok := m.bestPath[peer]; ok && ep.IsValid() {
		return PathDirect
	}
	return PathDERP
}

// Send transmits an encrypted payload via direct UDP if upgraded, else via DERP.
// If direct UDP fails (e.g. NAT expired), it transparently falls back to DERP.
func (m *MagicSock) Send(peer labnet.Key32, ciphertext []byte) (PathKind, error) {
	env := Envelope{FromNode: m.NodePub, ToNode: peer, Payload: ciphertext}
	if ep, ok := m.bestPath[peer]; ok && ep.IsValid() {
		if m.Fabric.SendUDP(m.PublicEP, ep, env) {
			return PathDirect, nil
		}
		// Direct path died -> drop cached direct endpoint and fall back to DERP
		m.Trace = append(m.Trace, fmt.Sprintf("%s: direct UDP to %s failed -> falling back to DERP", m.Name, ep))
		delete(m.bestPath, peer)
	}
	if err := m.DERP.Relay(env); err != nil {
		return "", err
	}
	return PathDERP, nil
}

// StartPathUpgrade sends Disco CallMeMaybe over DERP to trigger simultaneous UDP hole punching.
func (m *MagicSock) StartPathUpgrade(peer labnet.Key32) error {
	m.Trace = append(m.Trace, fmt.Sprintf("%s: sending Disco CallMeMaybe via DERP (candidate=%s)", m.Name, m.PublicEP))
	return m.DERP.Relay(Envelope{
		FromNode: m.NodePub,
		ToNode:   peer,
		IsDisco:  true,
		Disco: &DiscoMsg{
			Type:       DiscoCallMeMaybe,
			Candidates: []netip.AddrPort{m.PublicEP},
		},
	})
}

func (m *MagicSock) onReceive(path PathKind, fromEP netip.AddrPort, env Envelope) {
	if !env.IsDisco {
		m.Received = append(m.Received, ReceivedLog{
			From:    env.FromNode,
			Path:    path,
			Payload: string(env.Payload),
		})
		return
	}

	switch env.Disco.Type {
	case DiscoCallMeMaybe:
		// Peer wants direct UDP! We fire DiscoPing to their candidate(s) (opens our pinhole)
		// AND send our own candidate back via DERP if they haven't punched us yet.
		for _, cand := range env.Disco.Candidates {
			m.Trace = append(m.Trace, fmt.Sprintf("%s: got CallMeMaybe -> punching UDP DiscoPing to %s", m.Name, cand))
			// First ping may drop at remote NAT if remote hasn't punched yet, but opens OUR pinhole.
			_ = m.Fabric.SendUDP(m.PublicEP, cand, Envelope{
				FromNode: m.NodePub,
				ToNode:   env.FromNode,
				IsDisco:  true,
				Disco:    &DiscoMsg{Type: DiscoPing, TxID: "tx-1"},
			})
		}
		// Tell peer our candidate over DERP so they punch back
		_ = m.DERP.Relay(Envelope{
			FromNode: m.NodePub,
			ToNode:   env.FromNode,
			IsDisco:  true,
			Disco:    &DiscoMsg{Type: DiscoPing, TxID: "tx-kick", Candidates: []netip.AddrPort{m.PublicEP}},
		})

	case DiscoPing:
		if path == PathDERP {
			// Kick received over DERP -> punch direct UDP to peer's candidate!
			for _, cand := range env.Disco.Candidates {
				m.Trace = append(m.Trace, fmt.Sprintf("%s: punching direct UDP DiscoPing to %s", m.Name, cand))
				_ = m.Fabric.SendUDP(m.PublicEP, cand, Envelope{
					FromNode: m.NodePub,
					ToNode:   env.FromNode,
					IsDisco:  true,
					Disco:    &DiscoMsg{Type: DiscoPing, TxID: "tx-direct"},
				})
			}
			return
		}
		// Direct UDP Ping arrived! Both NAT pinholes are now open -> reply with DiscoPong & upgrade!
		m.bestPath[env.FromNode] = fromEP
		m.Trace = append(m.Trace, fmt.Sprintf("%s: received direct DiscoPing from %s -> replying DiscoPong & upgrading!", m.Name, fromEP))
		_ = m.Fabric.SendUDP(m.PublicEP, fromEP, Envelope{
			FromNode: m.NodePub,
			ToNode:   env.FromNode,
			IsDisco:  true,
			Disco:    &DiscoMsg{Type: DiscoPong, TxID: env.Disco.TxID, SrcAddr: fromEP},
		})

	case DiscoPong:
		// Confirmed bidirectional direct UDP path!
		m.bestPath[env.FromNode] = fromEP
		m.Trace = append(m.Trace, fmt.Sprintf("%s: received direct DiscoPong from %s -> UPGRADED to DIRECT UDP!", m.Name, fromEP))
	}
}
