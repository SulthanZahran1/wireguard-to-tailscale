package controlplane

import (
	"errors"
	"fmt"
	"net/netip"
	"slices"

	"wireguard-to-tailscale/pkg/labnet"
)

var (
	ErrNodeNotFound = errors.New("node not found")
)

// PeerInfo is what the coordination server distributes in a NetMap.
// Notice: ONLY public keys ever leave a node. Private keys never touch CoordServer.
type PeerInfo struct {
	Name       string
	MachinePub labnet.Key32 // long-lived device identity (node <-> coord)
	NodePub    labnet.Key32 // WireGuard data-plane key (node <-> node, rotatable)
	DiscoPub   labnet.Key32 // ephemeral NAT-traversal probe key
	TailscaleIP netip.Addr
	Endpoints  []netip.AddrPort
	HomeDERP   int
	AllowedIPs []netip.Prefix
}

// NetMap is the signed/pushed topology snapshot each node receives from CoordServer.
type NetMap struct {
	Revision uint64
	Self     PeerInfo
	Peers    []PeerInfo
}

// CoordServer models Tailscale's control plane: IPAM (100.64.0.0/10), key registry,
// endpoint rendezvous, and NetMap fan-out. It CANNOT decrypt peer traffic.
type CoordServer struct {
	nextHost uint32
	rev      uint64
	nodes    map[labnet.Key32]*PeerInfo // keyed by MachinePub
	order    []labnet.Key32
}

func NewCoordServer() *CoordServer {
	return &CoordServer{
		nextHost: 1, // 100.64.0.1, 100.64.0.2, ...
		nodes:    make(map[labnet.Key32]*PeerInfo),
	}
}

func (c *CoordServer) allocTailscaleIP() netip.Addr {
	h := c.nextHost
	c.nextHost++
	// 100.64.0.0/10 (RFC 6598 CGNAT range used by Tailscale)
	b1 := byte(64 + ((h >> 16) & 0x3f))
	b2 := byte((h >> 8) & 0xff)
	b3 := byte(h & 0xff)
	return netip.AddrFrom4([4]byte{100, b1, b2, b3})
}

// Register adds a machine to the tailnet and assigns a unique 100.64.x.y IP.
func (c *CoordServer) Register(name string, machinePub, nodePub, discoPub labnet.Key32, homeDERP int, endpoints []netip.AddrPort) PeerInfo {
	if existing, ok := c.nodes[machinePub]; ok {
		existing.NodePub = nodePub
		existing.DiscoPub = discoPub
		existing.HomeDERP = homeDERP
		existing.Endpoints = slices.Clone(endpoints)
		c.rev++
		return *existing
	}
	ip := c.allocTailscaleIP()
	info := &PeerInfo{
		Name:        name,
		MachinePub:  machinePub,
		NodePub:     nodePub,
		DiscoPub:    discoPub,
		TailscaleIP: ip,
		Endpoints:   slices.Clone(endpoints),
		HomeDERP:    homeDERP,
		AllowedIPs:  []netip.Prefix{netip.PrefixFrom(ip, 32)},
	}
	c.nodes[machinePub] = info
	c.order = append(c.order, machinePub)
	c.rev++
	return *info
}

// RotateNodeKey replaces a node's WireGuard NodeKey while keeping its MachineKey and IP intact.
func (c *CoordServer) RotateNodeKey(machinePub, newNodePub labnet.Key32) error {
	n, ok := c.nodes[machinePub]
	if !ok {
		return ErrNodeNotFound
	}
	n.NodePub = newNodePub
	c.rev++
	return nil
}

// UpdateEndpoints publishes newly discovered STUN / LAN endpoints without touching WireGuard keys.
func (c *CoordServer) UpdateEndpoints(machinePub labnet.Key32, endpoints []netip.AddrPort) error {
	n, ok := c.nodes[machinePub]
	if !ok {
		return ErrNodeNotFound
	}
	n.Endpoints = slices.Clone(endpoints)
	c.rev++
	return nil
}

// Revoke removes a compromised or decommissioned machine; all remaining peers drop it on the next NetMap.
func (c *CoordServer) Revoke(machinePub labnet.Key32) error {
	if _, ok := c.nodes[machinePub]; !ok {
		return ErrNodeNotFound
	}
	delete(c.nodes, machinePub)
	c.order = slices.DeleteFunc(c.order, func(k labnet.Key32) bool { return k == machinePub })
	c.rev++
	return nil
}

// NetMapFor builds the peer view pushed to machinePub.
func (c *CoordServer) NetMapFor(machinePub labnet.Key32) (NetMap, error) {
	self, ok := c.nodes[machinePub]
	if !ok {
		return NetMap{}, fmt.Errorf("%w: %s", ErrNodeNotFound, machinePub.Short())
	}
	nm := NetMap{
		Revision: c.rev,
		Self:     *self,
		Peers:    make([]PeerInfo, 0, len(c.order)-1),
	}
	for _, k := range c.order {
		if k == machinePub {
			continue
		}
		nm.Peers = append(nm.Peers, *c.nodes[k])
	}
	return nm, nil
}
