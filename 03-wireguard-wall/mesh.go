package wgwall

import (
	"fmt"
	"net/netip"
	"strings"

	"wireguard-to-tailscale/pkg/labnet"
)

// NodeSpec describes one machine in a raw, hand-managed WireGuard mesh.
type NodeSpec struct {
	Name        string
	OverlayIP   netip.Addr
	Keys        labnet.KeyPair
	PublicEP    netip.AddrPort // zero value means node sits behind NAT with no static public endpoint
	BehindNAT   bool
}

// MeshStats summarizes the operational blast radius of a raw WireGuard full mesh.
type MeshStats struct {
	Nodes                 int
	TotalPeerStanzas      int // N * (N - 1)
	ConfigsToEditOnAdd    int // adding 1 node requires editing all N existing nodes
	ConfigsToEditOnRotate int // rotating 1 key requires editing N - 1 peers
	UnreachablePairs      int // pairs where BOTH nodes are behind NAT with no static endpoint
}

// AnalyzeMesh computes the scaling and connectivity wall of raw WireGuard.
func AnalyzeMesh(nodes []NodeSpec) MeshStats {
	n := len(nodes)
	unreachable := 0
	for i := 0; i < n; i++ {
		for j := i + 1; j < n; j++ {
			if nodes[i].BehindNAT && nodes[j].BehindNAT && !nodes[i].PublicEP.IsValid() && !nodes[j].PublicEP.IsValid() {
				unreachable++
			}
		}
	}
	return MeshStats{
		Nodes:                 n,
		TotalPeerStanzas:      n * (n - 1),
		ConfigsToEditOnAdd:    n,
		ConfigsToEditOnRotate: max(0, n-1),
		UnreachablePairs:      unreachable,
	}
}

// RenderConfigs generates static wg0.conf files for every node in a full mesh.
func RenderConfigs(nodes []NodeSpec) map[string]string {
	out := make(map[string]string, len(nodes))
	for _, self := range nodes {
		var b strings.Builder
		fmt.Fprintf(&b, "[Interface]\n")
		fmt.Fprintf(&b, "# Node: %s\n", self.Name)
		fmt.Fprintf(&b, "Address = %s/32\n", self.OverlayIP)
		fmt.Fprintf(&b, "PrivateKey = %s...\n", self.Keys.Priv.Short())
		fmt.Fprintf(&b, "ListenPort = 51820\n")

		for _, peer := range nodes {
			if peer.Name == self.Name {
				continue
			}
			fmt.Fprintf(&b, "\n[Peer] # %s\n", peer.Name)
			fmt.Fprintf(&b, "PublicKey = %s...\n", peer.Keys.Pub.Short())
			fmt.Fprintf(&b, "AllowedIPs = %s/32\n", peer.OverlayIP)
			if peer.PublicEP.IsValid() {
				fmt.Fprintf(&b, "Endpoint = %s\n", peer.PublicEP)
			} else {
				fmt.Fprintf(&b, "# Endpoint = ??? (behind NAT; cannot initiate unless peer speaks first!)\n")
			}
		}
		out[self.Name] = b.String()
	}
	return out
}

// CanInitiateRawWG returns whether `from` can start a raw WireGuard handshake to `to`
// without an external coordination or NAT traversal mechanism.
func CanInitiateRawWG(from, to NodeSpec) (bool, string) {
	if to.PublicEP.IsValid() {
		return true, fmt.Sprintf("%s dials %s's static public endpoint %s", from.Name, to.Name, to.PublicEP)
	}
	return false, fmt.Sprintf("%s has no reachable static endpoint for %s (behind NAT)", from.Name, to.Name)
}
