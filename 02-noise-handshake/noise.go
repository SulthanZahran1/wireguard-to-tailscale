package noise

import (
	"crypto/cipher"
	"crypto/hmac"
	"encoding/binary"
	"errors"
	"fmt"
	"hash"
	"net/netip"
	"time"

	"golang.org/x/crypto/blake2s"
	"golang.org/x/crypto/chacha20poly1305"

	"wireguard-to-tailscale/pkg/labnet"
)

const (
	TypeHandshakeInit uint8 = 1
	TypeHandshakeResp uint8 = 2
	TypeTransport     uint8 = 4

	protocolName = "Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s"
	identifier   = "WireGuard v1 lab-edition"
)

var (
	// ErrSilentDrop mirrors WireGuard's silence guarantee: invalid, unauthenticated,
	// or replayed packets produce zero response on the wire.
	ErrSilentDrop = errors.New("silent drop")
)

// HandshakeInit is WireGuard message type 1 (1-RTT initiator -> responder).
type HandshakeInit struct {
	SenderIndex        uint32
	UnencryptedEphPub  labnet.Key32
	EncryptedStaticPub []byte // 32 + 16 AEAD tag
	EncryptedTimestamp []byte // 12 + 16 AEAD tag (anti-replay)
}

// HandshakeResp is WireGuard message type 2 (responder -> initiator).
type HandshakeResp struct {
	SenderIndex       uint32
	ReceiverIndex     uint32
	UnencryptedEphPub labnet.Key32
	EncryptedEmpty    []byte // 0 + 16 AEAD tag (proves possession of responder static + ephemeral)
}

// TransportMsg is WireGuard message type 4 (encrypted data plane packet).
type TransportMsg struct {
	ReceiverIndex uint32
	Counter       uint64
	Ciphertext    []byte
}

// ReplayWindow is a 64-packet sliding bitmap window (WireGuard uses a larger RFC 6479 window).
type ReplayWindow struct {
	maxCounter uint64
	bitmap     uint64
	seenAny    bool
}

func (w *ReplayWindow) Accept(counter uint64) bool {
	if !w.seenAny {
		w.seenAny = true
		w.maxCounter = counter
		w.bitmap = 1
		return true
	}
	if counter > w.maxCounter {
		shift := counter - w.maxCounter
		if shift >= 64 {
			w.bitmap = 1
		} else {
			w.bitmap = (w.bitmap << shift) | 1
		}
		w.maxCounter = counter
		return true
	}
	diff := w.maxCounter - counter
	if diff >= 64 {
		return false // too old
	}
	mask := uint64(1) << diff
	if w.bitmap&mask != 0 {
		return false // duplicate replay
	}
	w.bitmap |= mask
	return true
}

// Session holds derived symmetric transport keys for one handshake epoch.
type Session struct {
	LocalIndex  uint32
	RemoteIndex uint32
	PeerPub     labnet.Key32
	SendAEAD    cipher.AEAD
	RecvAEAD    cipher.AEAD
	SendCounter uint64
	Replay      ReplayWindow
}

// PeerState tracks a configured peer's static key, last-seen timestamp, and roaming endpoint.
type PeerState struct {
	Name          string
	StaticPub     labnet.Key32
	Endpoint      netip.AddrPort
	LastTimestamp int64
}

// Node models a single WireGuard interface with Noise_IK handshake + roaming transport.
type Node struct {
	Name         string
	Static       labnet.KeyPair
	peers        map[labnet.Key32]*PeerState
	sessions     map[uint32]*Session // localIndex -> active session
	pending      map[uint32]*pendingHandshake
	nextIdx      uint32
	nowFunc      func() time.Time
}

type pendingHandshake struct {
	chainingKey [32]byte
	hash        [32]byte
	ephemeral   labnet.KeyPair
	peerPub     labnet.Key32
}

func NewNode(name string, static labnet.KeyPair) *Node {
	return &Node{
		Name:     name,
		Static:   static,
		peers:    make(map[labnet.Key32]*PeerState),
		sessions: make(map[uint32]*Session),
		pending:  make(map[uint32]*pendingHandshake),
		nextIdx:  1,
		nowFunc:  time.Now,
	}
}

func (n *Node) AddPeer(name string, pub labnet.Key32, endpoint netip.AddrPort) {
	n.peers[pub] = &PeerState{Name: name, StaticPub: pub, Endpoint: endpoint}
}

func (n *Node) PeerEndpoint(pub labnet.Key32) netip.AddrPort {
	if p, ok := n.peers[pub]; ok {
		return p.Endpoint
	}
	return netip.AddrPort{}
}

// Initiate builds a Noise_IK HandshakeInit for peerPub.
func (n *Node) Initiate(peerPub labnet.Key32) (HandshakeInit, error) {
	if _, ok := n.peers[peerPub]; !ok {
		return HandshakeInit{}, fmt.Errorf("unknown peer %s", peerPub.Short())
	}
	ck, h := initSymmetricState(peerPub)
	eph := labnet.NewKeyPair()

	// e
	ck = kdf1(ck, eph.Pub[:])
	h = mixHash(h, eph.Pub[:])

	// es = DH(e_i, s_r)
	es, err := labnet.DH(eph.Priv, peerPub)
	if err != nil {
		return HandshakeInit{}, err
	}
	ck, k1 := kdf2(ck, es[:])

	// Encrypt initiator static pub (hides identity from passive observers)
	encStatic := sealZeroNonce(k1, n.Static.Pub[:], h[:])
	h = mixHash(h, encStatic)

	// ss = DH(s_i, s_r)
	ss, err := labnet.DH(n.Static.Priv, peerPub)
	if err != nil {
		return HandshakeInit{}, err
	}
	ck, k2 := kdf2(ck, ss[:])

	// Encrypt monotonic timestamp (anti-replay of handshake initiation)
	tsBytes := encodeTimestamp(n.nowFunc().UnixNano())
	encTS := sealZeroNonce(k2, tsBytes, h[:])
	h = mixHash(h, encTS)

	idx := n.allocIndex()
	n.pending[idx] = &pendingHandshake{
		chainingKey: ck,
		hash:        h,
		ephemeral:   eph,
		peerPub:     peerPub,
	}
	return HandshakeInit{
		SenderIndex:        idx,
		UnencryptedEphPub:  eph.Pub,
		EncryptedStaticPub: encStatic,
		EncryptedTimestamp: encTS,
	}, nil
}

// HandleInit processes HandshakeInit. Any failure returns ErrSilentDrop.
func (n *Node) HandleInit(from netip.AddrPort, msg HandshakeInit) (HandshakeResp, *Session, error) {
	ck, h := initSymmetricState(n.Static.Pub)

	// e
	ck = kdf1(ck, msg.UnencryptedEphPub[:])
	h = mixHash(h, msg.UnencryptedEphPub[:])

	// es = DH(s_r, e_i)
	es, err := labnet.DH(n.Static.Priv, msg.UnencryptedEphPub)
	if err != nil {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	ck, k1 := kdf2(ck, es[:])

	// Decrypt initiator static pub
	staticBytes, err := openZeroNonce(k1, msg.EncryptedStaticPub, h[:])
	if err != nil || len(staticBytes) != 32 {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	var peerPub labnet.Key32
	copy(peerPub[:], staticBytes)
	peer, ok := n.peers[peerPub]
	if !ok {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	h = mixHash(h, msg.EncryptedStaticPub)

	// ss = DH(s_r, s_i)
	ss, err := labnet.DH(n.Static.Priv, peerPub)
	if err != nil {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	ck, k2 := kdf2(ck, ss[:])

	// Decrypt and check monotonic timestamp
	tsBytes, err := openZeroNonce(k2, msg.EncryptedTimestamp, h[:])
	if err != nil || len(tsBytes) != 12 {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	ts := decodeTimestamp(tsBytes)
	if ts <= peer.LastTimestamp {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	peer.LastTimestamp = ts
	h = mixHash(h, msg.EncryptedTimestamp)

	// Responder generates ephemeral e_r
	ephR := labnet.NewKeyPair()
	ck = kdf1(ck, ephR.Pub[:])
	h = mixHash(h, ephR.Pub[:])

	// ee = DH(e_r, e_i)
	ee, err := labnet.DH(ephR.Priv, msg.UnencryptedEphPub)
	if err != nil {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	ck = kdf1(ck, ee[:])

	// se = DH(e_r, s_i)
	se, err := labnet.DH(ephR.Priv, peerPub)
	if err != nil {
		return HandshakeResp{}, nil, ErrSilentDrop
	}
	ck, tau, k3 := kdf3(ck, se[:])
	h = mixHash(h, tau[:])

	encEmpty := sealZeroNonce(k3, nil, h[:])
	h = mixHash(h, encEmpty)

	// Derive transport keys: responder receives on tSend (initiator->responder), sends on tRecv
	tInitToResp, tRespToInit := kdf2(ck, nil)
	localIdx := n.allocIndex()
	sess := newSession(localIdx, msg.SenderIndex, peerPub, tRespToInit, tInitToResp)
	n.sessions[localIdx] = sess

	// Authenticated handshake updates peer endpoint (roaming)
	if from.IsValid() {
		peer.Endpoint = from
	}

	return HandshakeResp{
		SenderIndex:       localIdx,
		ReceiverIndex:     msg.SenderIndex,
		UnencryptedEphPub: ephR.Pub,
		EncryptedEmpty:    encEmpty,
	}, sess, nil
}

// HandleResp completes the 1-RTT handshake on the initiator side.
func (n *Node) HandleResp(from netip.AddrPort, msg HandshakeResp) (*Session, error) {
	p, ok := n.pending[msg.ReceiverIndex]
	if !ok {
		return nil, ErrSilentDrop
	}
	ck, h := p.chainingKey, p.hash

	// e_r
	ck = kdf1(ck, msg.UnencryptedEphPub[:])
	h = mixHash(h, msg.UnencryptedEphPub[:])

	// ee = DH(e_i, e_r)
	ee, err := labnet.DH(p.ephemeral.Priv, msg.UnencryptedEphPub)
	if err != nil {
		return nil, ErrSilentDrop
	}
	ck = kdf1(ck, ee[:])

	// se = DH(s_i, e_r)
	se, err := labnet.DH(n.Static.Priv, msg.UnencryptedEphPub)
	if err != nil {
		return nil, ErrSilentDrop
	}
	ck, tau, k3 := kdf3(ck, se[:])
	h = mixHash(h, tau[:])

	if _, err := openZeroNonce(k3, msg.EncryptedEmpty, h[:]); err != nil {
		return nil, ErrSilentDrop
	}
	delete(n.pending, msg.ReceiverIndex)

	tInitToResp, tRespToInit := kdf2(ck, nil)
	sess := newSession(msg.ReceiverIndex, msg.SenderIndex, p.peerPub, tInitToResp, tRespToInit)
	n.sessions[msg.ReceiverIndex] = sess

	if from.IsValid() {
		n.peers[p.peerPub].Endpoint = from
	}
	return sess, nil
}

// Seal encrypts plaintext into a WireGuard TransportMsg using an established session.
func (n *Node) Seal(sess *Session, plaintext []byte) TransportMsg {
	counter := sess.SendCounter
	sess.SendCounter++
	var nonce [12]byte
	binary.LittleEndian.PutUint64(nonce[4:], counter)
	ct := sess.SendAEAD.Seal(nil, nonce[:], plaintext, nil)
	return TransportMsg{
		ReceiverIndex: sess.RemoteIndex,
		Counter:       counter,
		Ciphertext:    ct,
	}
}

// Open authenticates, checks the replay window, decrypts, and applies endpoint roaming.
func (n *Node) Open(from netip.AddrPort, msg TransportMsg) (plaintext []byte, peerPub labnet.Key32, roamed bool, err error) {
	sess, ok := n.sessions[msg.ReceiverIndex]
	if !ok {
		return nil, labnet.Key32{}, false, ErrSilentDrop
	}
	var nonce [12]byte
	binary.LittleEndian.PutUint64(nonce[4:], msg.Counter)
	pt, err := sess.RecvAEAD.Open(nil, nonce[:], msg.Ciphertext, nil)
	if err != nil {
		// Crucial: do NOT update replay window or roaming endpoint if AEAD fails!
		return nil, labnet.Key32{}, false, ErrSilentDrop
	}
	if !sess.Replay.Accept(msg.Counter) {
		return nil, labnet.Key32{}, false, ErrSilentDrop
	}
	peer := n.peers[sess.PeerPub]
	if from.IsValid() && peer.Endpoint != from {
		peer.Endpoint = from
		roamed = true
	}
	return pt, sess.PeerPub, roamed, nil
}

func (n *Node) allocIndex() uint32 {
	idx := n.nextIdx
	n.nextIdx++
	return idx
}

func newSession(localIdx, remoteIdx uint32, peerPub labnet.Key32, sendKey, recvKey [32]byte) *Session {
	sAEAD, _ := chacha20poly1305.New(sendKey[:])
	rAEAD, _ := chacha20poly1305.New(recvKey[:])
	return &Session{
		LocalIndex:  localIdx,
		RemoteIndex: remoteIdx,
		PeerPub:     peerPub,
		SendAEAD:    sAEAD,
		RecvAEAD:    rAEAD,
	}
}

// --- Noise / BLAKE2s / HKDF primitives ---

func initSymmetricState(responderStatic labnet.Key32) (ck [32]byte, h [32]byte) {
	ck = blake2s.Sum256([]byte(protocolName))
	h = mixHash(ck, []byte(identifier))
	h = mixHash(h, responderStatic[:])
	return ck, h
}

func mixHash(h [32]byte, data []byte) [32]byte {
	hasher, _ := blake2s.New256(nil)
	hasher.Write(h[:])
	hasher.Write(data)
	var out [32]byte
	copy(out[:], hasher.Sum(nil))
	return out
}

func hmacBlake2s(key, data []byte) [32]byte {
	m := hmac.New(func() hash.Hash {
		h, _ := blake2s.New256(nil)
		return h
	}, key)
	m.Write(data)
	var out [32]byte
	copy(out[:], m.Sum(nil))
	return out
}

func kdf1(ck [32]byte, input []byte) [32]byte {
	t0 := hmacBlake2s(ck[:], input)
	return hmacBlake2s(t0[:], []byte{1})
}

func kdf2(ck [32]byte, input []byte) ([32]byte, [32]byte) {
	t0 := hmacBlake2s(ck[:], input)
	t1 := hmacBlake2s(t0[:], []byte{1})
	t2 := hmacBlake2s(t0[:], append(t1[:], 2))
	return t1, t2
}

func kdf3(ck [32]byte, input []byte) ([32]byte, [32]byte, [32]byte) {
	t0 := hmacBlake2s(ck[:], input)
	t1 := hmacBlake2s(t0[:], []byte{1})
	t2 := hmacBlake2s(t0[:], append(t1[:], 2))
	t3 := hmacBlake2s(t0[:], append(t2[:], 3))
	return t1, t2, t3
}

func sealZeroNonce(key [32]byte, pt, aad []byte) []byte {
	aead, _ := chacha20poly1305.New(key[:])
	var zero [12]byte
	return aead.Seal(nil, zero[:], pt, aad)
}

func openZeroNonce(key [32]byte, ct, aad []byte) ([]byte, error) {
	aead, _ := chacha20poly1305.New(key[:])
	var zero [12]byte
	return aead.Open(nil, zero[:], ct, aad)
}

func encodeTimestamp(unixNano int64) []byte {
	b := make([]byte, 12)
	binary.BigEndian.PutUint64(b[0:8], uint64(unixNano/1e9))
	binary.BigEndian.PutUint32(b[8:12], uint32(unixNano%1e9))
	return b
}

func decodeTimestamp(b []byte) int64 {
	sec := int64(binary.BigEndian.Uint64(b[0:8]))
	nsec := int64(binary.BigEndian.Uint32(b[8:12]))
	return sec*1e9 + nsec
}
