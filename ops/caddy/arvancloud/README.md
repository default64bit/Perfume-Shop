# caddy-dns/arvancloud (patched copy)

Copy of https://github.com/caddy-dns/arvancloud at commit `ad73c7fbcd89b700bf100dbc2965ccf1e036658f` (MIT, see LICENSE), built into the Caddy release image by `../Dockerfile`.

Changes from upstream:
- `Provision` no longer prints the API key when it is rejected (upstream put the whole value into the error, which leaked near-miss secrets into logs). Covered by `module_test.go`.
- Package name `arvancloud` instead of `template`; `go.mod` requires Caddy v2.10.2.

Review notes: the key is only sent in the `Authorization` header of requests to `napi.arvancloud.ir`; no error built in `libdns/arvancloud` includes request headers.

TODO (needs the repository owner): fork this and `libdns/arvancloud` under the shop's GitHub account, send the key-leak fix upstream, then replace the local path in the `--with` line of `../Dockerfile` with the fork commit.
