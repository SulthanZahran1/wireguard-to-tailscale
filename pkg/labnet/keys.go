package labnet

import (
	"crypto/ecdh"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"net/netip"
)

// Key32 is a 32-byte X25519 public or private key (WireGuard / Node / Machine / Disco).
type Key32 [32]byte

func (k Key32) Short() string {
	return base64.StdEncoding.EncodeToString(k[:])[:8]
}

func (k Key32) String() string {
	return base64.StdEncoding.EncodeToString(k[:])
}

func (k Key32) IsZero() bool {
	return k == Key32{}
}

// KeyPair holds an X25519 private/public pair.
type KeyPair struct {
	Priv Key32
	Pub  Key32
}

// NewKeyPair generates a fresh Curve25519 key pair using crypto/ecdh.
func NewKeyPair() KeyPair {
	priv, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		panic(fmt.Sprintf("x25519 keygen: %v", err))
	}
	var kp KeyPair
	copy(kp.Priv[:], priv.Bytes())
	copy(kp.Pub[:], priv.PublicKey().Bytes())
	return kp
}

// DH computes X25519(priv, peerPub).
func DH(priv, peerPub Key32) (Key32, error) {
	p, err := ecdh.X25519().NewPrivateKey(priv[:])
	if err != nil {
		return Key32{}, err
	}
	pub, err := ecdh.X25519().NewPublicKey(peerPub[:])
	if err != nil {
		return Key32{}, err
	}
	shared, err := p.ECDH(pub)
	if err != nil {
		return Key32{}, err
	}
	var out Key32
	copy(out[:], shared)
	return out, nil
}

// SignKeyPair holds an Ed25519 signing key pair (used for Tailnet Lock).
type SignKeyPair struct {
	Priv ed25519.PrivateKey
	Pub  ed25519.PublicKey
}

func NewSignKeyPair() SignKeyPair {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		panic(fmt.Sprintf("ed25519 keygen: %v", err))
	}
	return SignKeyPair{Priv: priv, Pub: pub}
}

// IPPacket models a minimal inner L3/L4 packet carried inside a WireGuard tunnel.
type IPPacket struct {
	Src     netip.Addr
	Dst     netip.Addr
	Proto   string // "tcp", "udp", "icmp"
	SrcPort uint16
	DstPort uint16
	Payload []byte
}

func (p IPPacket) String() string {
	if p.Proto == "icmp" || (p.SrcPort == 0 && p.DstPort == 0) {
		return fmt.Sprintf("%s %s -> %s (%q)", p.Proto, p.Src, p.Dst, string(p.Payload))
	}
	return fmt.Sprintf("%s %s:%d -> %s:%d (%q)", p.Proto, p.Src, p.SrcPort, p.Dst, p.DstPort, string(p.Payload))
}
