package cryptokey

import (
	"errors"
	"fmt"
	"net/netip"

	"wireguard-to-tailscale/pkg/labnet"
)

var (
	ErrNoRoute      = errors.New("no route to destination (no matching AllowedIPs)")
	ErrUnknownPeer  = errors.New("unknown peer public key")
	ErrSourceSpoof  = errors.New("cryptokey reverse-path check failed: source IP not owned by peer")
	ErrInvalidPref  = errors.New("invalid CIDR prefix")
)

// Peer represents a configured WireGuard peer entry.
type Peer struct {
	Name       string
	PublicKey  labnet.Key32
	Endpoint   netip.AddrPort
	AllowedIPs []netip.Prefix
}

// Router implements WireGuard's Cryptokey Routing table:
//   - Outbound: Destination IP -> longest-prefix match -> Peer public key
//   - Inbound:  Authenticated Peer public key + Source IP -> must match the
//               longest-prefix owner for Source IP.
type Router struct {
	peers    map[labnet.Key32]*Peer
	prefixes map[netip.Prefix]labnet.Key32 // exact normalized prefix -> owning peer key
}

func NewRouter() *Router {
	return &Router{
		peers:    make(map[labnet.Key32]*Peer),
		prefixes: make(map[netip.Prefix]labnet.Key32),
	}
}

// AddPeer registers or updates a peer. Just like kernel WireGuard, if a new peer
// claims an exact prefix already owned by another peer, the new peer steals it.
func (r *Router) AddPeer(p Peer) error {
	cp := p
	cp.AllowedIPs = make([]netip.Prefix, 0, len(p.AllowedIPs))
	for _, pref := range p.AllowedIPs {
		if !pref.IsValid() {
			return fmt.Errorf("%w: %v", ErrInvalidPref, pref)
		}
		masked := pref.Masked()
		cp.AllowedIPs = append(cp.AllowedIPs, masked)
		r.prefixes[masked] = p.PublicKey
	}
	r.peers[p.PublicKey] = &cp
	return nil
}

// longestPrefixOwner finds the peer owning the most specific prefix containing addr.
func (r *Router) longestPrefixOwner(addr netip.Addr) (labnet.Key32, netip.Prefix, bool) {
	var (
		bestKey  labnet.Key32
		bestPref netip.Prefix
		bestBits = -1
	)
	for pref, key := range r.prefixes {
		if pref.Contains(addr) && pref.Bits() > bestBits {
			bestBits = pref.Bits()
			bestPref = pref
			bestKey = key
		}
	}
	if bestBits < 0 {
		return labnet.Key32{}, netip.Prefix{}, false
	}
	return bestKey, bestPref, true
}

// RouteOutbound selects the peer that should receive pkt based on pkt.Dst.
func (r *Router) RouteOutbound(pkt labnet.IPPacket) (Peer, netip.Prefix, error) {
	key, pref, ok := r.longestPrefixOwner(pkt.Dst)
	if !ok {
		return Peer{}, netip.Prefix{}, fmt.Errorf("%w: dst=%s", ErrNoRoute, pkt.Dst)
	}
	return *r.peers[key], pref, nil
}

// ValidateInbound checks WireGuard's cryptokey reverse-path filter:
// after decrypting a packet authenticated as authPeerKey, pkt.Src MUST resolve
// via longest-prefix match back to authPeerKey.
func (r *Router) ValidateInbound(authPeerKey labnet.Key32, pkt labnet.IPPacket) error {
	if _, ok := r.peers[authPeerKey]; !ok {
		return ErrUnknownPeer
	}
	ownerKey, matchedPref, ok := r.longestPrefixOwner(pkt.Src)
	if !ok || ownerKey != authPeerKey {
		ownerName := "<none>"
		if ok {
			ownerName = r.peers[ownerKey].Name
		}
		return fmt.Errorf("%w: src=%s authenticated-as=%s but LPM (%s) belongs to %s",
			ErrSourceSpoof, pkt.Src, r.peers[authPeerKey].Name, matchedPref, ownerName)
	}
	return nil
}
