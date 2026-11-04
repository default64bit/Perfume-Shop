package arvancloud

import (
	"strings"
	"testing"

	"github.com/caddyserver/caddy/v2"
	"github.com/caddyserver/caddy/v2/caddyconfig/caddyfile"
	"github.com/libdns/arvancloud"
)

func provisionWith(key string) error {
	p := &Provider{&arvancloud.Provider{AuthAPIKey: key}}
	return p.Provision(caddy.Context{})
}

// An invalid key must be rejected without ever appearing in the error text, including near-miss values
// (wrapped in quotes or braces, truncated) that are one edit away from the real secret.
func TestProvisionErrorNeverContainsKey(t *testing.T) {
	secrets := []string{
		"SECRET-not-a-uuid-12345",
		`"0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f"`,
		"{0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f}",
		"0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5",
	}
	for _, secret := range secrets {
		err := provisionWith(secret)
		if err == nil {
			t.Fatalf("expected an error for %q", secret)
		}
		if strings.Contains(err.Error(), secret) || strings.Contains(err.Error(), strings.Trim(secret, `"{}`)) {
			t.Fatalf("error leaks the key: %v", err)
		}
	}
}

func TestProvisionAcceptsValidKey(t *testing.T) {
	if err := provisionWith("0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f"); err != nil {
		t.Fatalf("valid key rejected: %v", err)
	}
}

func TestUnmarshalCaddyfile(t *testing.T) {
	p := &Provider{new(arvancloud.Provider)}
	if err := p.UnmarshalCaddyfile(caddyfile.NewTestDispenser("arvancloud abc")); err != nil {
		t.Fatal(err)
	}
	if p.Provider.AuthAPIKey != "abc" {
		t.Fatalf("key not read: %q", p.Provider.AuthAPIKey)
	}
	if err := (&Provider{new(arvancloud.Provider)}).UnmarshalCaddyfile(caddyfile.NewTestDispenser("arvancloud")); err == nil {
		t.Fatal("missing key must be an error")
	}
}
