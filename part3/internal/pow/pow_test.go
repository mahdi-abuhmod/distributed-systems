package pow

import (
	"crypto/sha256"
	"math"
	"testing"
)

func TestDecimalEncodingAndBufferReuse(t *testing.T) {
	h := New("héllo")
	for _, tc := range []struct {
		nonce   uint64
		decimal string
	}{{0, "0"}, {11, "11"}, {math.MaxUint64, "18446744073709551615"}, {2, "2"}} {
		want := sha256.Sum256([]byte("héllo" + tc.decimal))
		if got := h.Sum(tc.nonce); got != want {
			t.Fatalf("nonce %d: %x != %x", tc.nonce, got, want)
		}
	}
}
func TestDifficultyCountsHexDigits(t *testing.T) {
	var hash [32]byte
	for d := uint32(1); d <= 8; d++ {
		if !Matches(hash, d) {
			t.Fatalf("zero digest should match %d", d)
		}
		probe := hash
		pos := (d - 1) / 2
		probe[pos] = 0x10
		if Matches(probe, d) {
			t.Fatalf("bad prefix accepted at difficulty %d", d)
		}
		probe[pos] = 1
		if Matches(probe, d) != (d%2 == 1) {
			t.Fatalf("low nibble at difficulty %d", d)
		}
	}
	if Matches(hash, 0) || Matches(hash, 9) {
		t.Fatal("accepted invalid difficulty")
	}
}
