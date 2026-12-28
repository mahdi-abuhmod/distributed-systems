package pow

import (
	"crypto/sha256"
	"strconv"
)

// Each search owns its buffer so repeated hashes reuse the decimal nonce storage.
type Hasher struct{ prefix []byte }

func New(data string) Hasher {
	b := make([]byte, len(data), len(data)+20)
	copy(b, data)
	return Hasher{prefix: b}
}

func (h Hasher) Sum(nonce uint64) [sha256.Size]byte {
	return sha256.Sum256(strconv.AppendUint(h.prefix, nonce, 10))
}

func Matches(sum [sha256.Size]byte, difficulty uint32) bool {
	if difficulty < 1 || difficulty > 8 {
		return false
	}
	for i := uint32(0); i < difficulty/2; i++ {
		if sum[i] != 0 {
			return false
		}
	}
	return difficulty%2 == 0 || sum[difficulty/2] < 16
}
