# What the Iran VPS can reach: Docker install, image pulls, certificates

- **Ticket:** issue #382 (child of map #381). Feeds the VPS reachability probe (#383) and the "Not yet specified" items on #381 (TLS fallback, host Node, base-image sourcing).
- **Researched:** 2026-11-02. All URLs below were accessed on 2026-11-02 unless a different date is given.
- **Target:** Hostiran VPS 213.176.28.179, AS59441, Mashhad. Domain `peydaperfume.com`.
- **Question:** which services in our build-and-run path are reachable and usable from an Iranian datacenter IP, why or why not, and what the established workarounds are.
- **Scope:** facts, expectations and options. Nothing here is a decision. **This research could not test from inside Iran.** Every "expected status" is a prediction. The live probe on the VPS (#383) is the ground truth.

## How to read this

- **[primary]** Taken from the owner of the fact: a vendor policy or legal page, the mirror operator's own docs, or the CA's own statement.
- **[ooni]** OONI measurement data from Iran (`api.ooni.io` aggregation API). These are real measurements made inside Iran, mostly on consumer ISPs. They capture government filtering. A vendor's own geo-block (a 403) is not reliably flagged as an anomaly.
- **[outside]** Measured by this research on 2026-11-02 from a **US egress** (Cloudflare trace `loc=US`), not from Iran. This shows only that an endpoint exists, how it authenticates, and what it serves. It says nothing about reachability from Iran.
- **[community]** Forum posts, third-party tools, news. Plausible, not authoritative.
- **[gap]** Could not be established. The probe must answer it.

## Summary

| Service | Expected status from the VPS | Why | Workaround if blocked | Source(s) |
|---|---|---|---|---|
| Docker Hub pulls (`registry-1.docker.io`, `auth.docker.io`) | **Blocked (403)** | Docker's terms bar use in OFAC-embargoed countries. Docker returns 403 to Iranian IPs, citing US export controls. | Iranian pull-through mirrors via `registry-mirrors` or an image prefix: `docker.arvancloud.ir`, `focker.ir`, `docker-mirror.liara.ir`, `docker.iranserver.com`, `hub.hamdocker.ir`, `registry.docker.ir`. All six served the **same digests** as Docker Hub for our four pinned images [outside]. Pin by digest. | [primary] Docker SSA §17 and Force Majeure; [community] Docker forum 141678, hub-feedback #369; [primary] focker.ir, docs.liara.ir/mirrors/docker |
| Docker Engine apt repo (`download.docker.com`, `get.docker.com`) | **Likely blocked** [gap] | Docker Inc. property under the same export-control terms. Several old Iranian 403 reports exist. | Install the Ubuntu or Debian archive packages instead (`docker.io` + `docker-compose-v2` on Ubuntu) from an Iranian archive mirror. Hostiran runs an official Ubuntu mirror. No Iranian docker-ce mirror was confirmed. | [primary] docs.docker.com/engine/install/ubuntu, packages.ubuntu.com, Launchpad mirror page; [community] Docker forum 52313 |
| Ubuntu/Debian archives | **Reachable via Iranian mirrors**; Canonical/Debian upstream [gap] | Distro mirrors inside Iran avoid international links. | `ubuntu.hostiran.ir/ubuntuarchive/` (Hostiran, official Launchpad mirror), `linux-mirror.liara.ir/repository/ubuntu/`, `mirror.iranserver.com/ubuntu/`, `mirror.mobinhost.com`. | [primary] Launchpad mirror pages, docs.liara.ir/mirrors/ubuntu |
| GHCR private images (`ghcr.io`, `pkg-containers.githubusercontent.com`) | **Probably reachable** [gap] | GitHub holds an OFAC licence covering "all public and private services" for Iran, free and paid (Jan 2021). The government is not known to filter it. No OONI data for `ghcr.io`. | If blocked: **no Iranian mirror can serve our private images.** Liara's `ghcr-mirror.liara.ir` is a Harbor proxy cache that pulls with the operator's credential; our repo returned `NOT_FOUND` [outside]. Real options: a relay or pull-through cache outside Iran; CI pushing to a private Iranian registry; or `docker save`/`load` transport. | [primary] GitHub trade-controls page, GitHub blog 2021-01-05, Harbor proxy-cache docs, docs.liara.ir/mirrors/ghcr; [outside] |
| `api.github.com` (release discovery, Deployment status) | **Probably reachable** | Same OFAC licence. Iranian ISPs largely do not filter it: OONI 465/477 OK for Aug–Oct 2026, and github.com 859/908 OK. | A relay outside Iran if it fails. | [primary] GitHub trade-controls; [ooni] |
| npm registry / Corepack → pnpm 12.14.0 | **Probably reachable** [gap]; mirror available | npm is GitHub-owned, so the same licence applies. Registry reads are anonymous. No OONI data. | `COREPACK_NPM_REGISTRY=https://package-mirror.liara.ir/repository/npm/` (Liara npm mirror). It serves pnpm 12.14.0 with the **same sha512 integrity** as npmjs [outside]. | [primary] corepack README, docs.liara.ir/mirrors/npm; [outside] |
| Node 24 on the host (`nodejs.org`, `deb.nodesource.com`) | **Unknown** [gap] | No primary statement either way. Neither Ubuntu 26.04 (nodejs 22) nor Debian 13 (nodejs 20) ships Node 24. Liara has no Node-binaries mirror. | Run the host-Node steps (`verify-deployment.mjs`, `backup-status`) inside the `tools` image (preferred), or copy `node` out of a `node:24-bookworm-slim` image pulled via a mirror. | [primary] packages.ubuntu.com, packages.debian.org, docs.liara.ir/mirrors |
| Let's Encrypt ACME API (`acme-v02.api.letsencrypt.org`) outbound | **Probably reachable** outside shutdowns [gap] | Staff said in 2021 that a block of the LE *website* from Iran did not affect the API. OONI shows `letsencrypt.org` (website) 336/455 OK. The API is not measured. | Retry/backoff is built into Caddy. If it is persistently blocked, use DNS-01 with an external DNS provider, or another CA. | [primary] LE community 156871 (staff); [ooni] |
| Let's Encrypt **policy**: issuing to a `.com` on an Iranian IP | **Allowed today** for non-governmental subscribers | SA v1.7 (2026-06-04) briefly required subscribers to warrant they are not *located in* a comprehensively sanctioned country. **v1.8 (2026-07-06) removed that warranty.** LE says this "does not change where or to whom Let's Encrypt issues certificates." Non-governmental parties in comprehensively sanctioned countries are covered by exemptions. | None needed while v1.8 stands. Watch for future SA changes. | [primary] LE SA v1.7 and v1.8 PDFs, LE community 248355 |
| LE **validation inbound** (HTTP-01 on :80 / TLS-ALPN-01 on :443 from LE's global perspectives) | **Works only while Iran's international inbound path is open** | Multi-perspective validation: several remote vantage points worldwide must reach the server, with at most one failure allowed. In 2026 Iran had near-total shutdowns (Jan 8–27, Feb 28–May 26). An Iranian user reported that LE could reach neither direction during the outage. | 90-day certificates renew at about day 60, so roughly a 30-day outage buffer. That shrinks when the default drops to 64 days (2027-02-10) and 45 days (2028-02-16). DNS-01 removes the inbound leg but still needs ACME outbound. | [primary] LE 2025-12-02 lifetimes post, Caddy docs; [community] LE community 218158, 246416; [primary] Cloudflare blog May 2026 |
| Alternative ACME CAs | **ZeroSSL possible; GTS and Buypass not** | ZeroSSL (ZeroSSL GmbH, Austrian law; terms silent on sanctions) needs EAB credentials from a ZeroSSL account. Google Trust Services needs a Google Cloud project, and Google restricts business services in Iran. Buypass ended ACME issuance in Oct 2025. | ZeroSSL via Caddy `acme` issuer with EAB as the fallback. Our Caddyfile pins only LE, which **disables Caddy's default LE→ZeroSSL fallback**. | [primary] zerossl.com terms + ACME docs, Caddy automatic-HTTPS docs, gcloud publicca reference, Google Workspace availability page; [community] Buypass notices |
| Telegram Bot API (`api.telegram.org`) | **Unclear on AS59441; blocked on consumer ISPs** | Iran-wide, OONI's `telegram` test is 12629/13155 anomalous (Aug–Oct 2026), with 4051 *confirmed* blocks of telegram.org. On **AS59441 itself**, OONI's `telegram` test passed every run since 2025-08-27 (small sample, about 20 runs), after confirmed blocks in May–Aug 2025. | Probe it. If blocked, use the outbound proxy / relay options in `docs/research/telegram-bot-facts.md` (branch `research/telegram-bot-facts`). Telegram is not on the deploy path. | [ooni] |
| Iranian national shutdowns | **Recurring risk** | 2026 saw two multi-week near-total international cutoffs. Datacenter behaviour during them is not documented. | Pull-based deploy simply waits (decision 5 on #381). Certificate renewal is the time-critical item. | [primary] Cloudflare blog May 2026; [community] news |

## 1. Docker Hub and Docker Inc. downloads

### Policy

- Docker Subscription Service Agreement §17 "Export Restrictions": the Services "may not be used, transferred or otherwise exported or re-exported to countries as to which the United States, maintains an embargo". The Force Majeure clause adds that "access to the Services may be restricted in such countries". It does not name countries. [primary] https://www.docker.com/legal/docker-subscription-service-agreement/
- Iran is under comprehensive US sanctions, so it falls under that clause. [primary, inference from the clause]
- Docker's block message, as users quote it, says Docker blocks IP addresses in Cuba, Iran, North Korea, Crimea, Sudan and Syria to comply with US export control rules. [community] https://forums.docker.com/t/docker-hub-is-not-accessible-from-russia/141678; Iranian 403 reports in https://github.com/docker/hub-feedback/issues/369 (2015 onward).
- Docker's docs say `registry-mirrors` applies to Docker Hub only: "It's currently not possible to mirror another private registry. Only the central Hub can be mirrored." [primary] https://docs.docker.com/docker-hub/image-library/mirror/
- No primary source says whether `download.docker.com` (the apt repo, behind a CDN) applies the same geo-block. Old reports of 403 on `.deb` downloads exist but are not Iran-specific. [gap] [community] https://forums.docker.com/t/download-of-docker-client-returns-403-forbidden-html/52313

### Installing Docker Engine without `download.docker.com`

Docker's own guide uses `https://download.docker.com/linux/ubuntu` with key `/linux/ubuntu/gpg`. It lists `docker.io`, `docker-compose`, `docker-compose-v2` and others as "unofficial packages to uninstall". Supported releases are 22.04, 24.04, 26.04 and 26.10. [primary] https://docs.docker.com/engine/install/ubuntu/

Distro packages are the realistic alternative. They come from the distro archive, so any Iranian archive mirror serves them. Versions at the time of writing [primary] packages.ubuntu.com / packages.debian.org:

| Release | `docker.io` | Compose v2 package |
|---|---|---|
| Ubuntu 24.04 noble-updates | 29.1.3 | `docker-compose-v2` 2.40.3 |
| Ubuntu 26.04 resolute | 29.1.3 | `docker-compose-v2` 2.40.3 |
| Debian 13 trixie | 26.1.5 | `docker-compose` 2.26.1 |
| Debian 12 bookworm | 20.10.24 | (none in main; too old) |

Implications:

- On Ubuntu 24.04/26.04, `apt install docker.io docker-compose-v2` gives a current Engine plus the `docker compose` plugin. This matches the runbook's requirement that "`docker compose version` works". [primary for versions; the runbook requirement is from `docs/architecture/vps-runbook.md`]
- This is distro-maintained, not Docker Inc.'s build. Docker's guide calls it "unofficial". [primary]
- No Iranian mirror of the docker-ce apt repo was confirmed. `mirror.iranserver.com/docker-ce/`, `mirror.mobinhost.com/docker-ce/` and `linux-mirror.liara.ir/repository/docker-ce/` all returned 404 [outside]. `mirror.arvancloud.ir/docker-ce/linux/ubuntu/gpg` returned 503 [outside]; it may exist but be restricted to Iranian clients. [gap]

### Iranian apt archive mirrors

- **Hostiran** (the VPS provider) is an "Official" Launchpad Ubuntu archive mirror: `http(s)://ubuntu.hostiran.ir/ubuntuarchive/` (also ftp and rsync). Launchpad "last verified" it on 2026-10-31, but reports "no versions found". The host did not answer from the US [outside], which suggests it is restricted to Iranian clients. [primary] https://launchpad.net/ubuntu/+mirror/ubuntu.hostiran.ir-archive
- **IranServer**: Launchpad-listed mirror `mirror.iranserver.com`. `/ubuntu/dists/noble/Release` served 200 [outside]. [primary] https://launchpad.net/ubuntu/+mirror/mirror.iranserver.com-archive
- **Liara**: `http://linux-mirror.liara.ir/repository/ubuntu/` and `/repository/ubuntu-security/`, deb822 example with `Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg`. Debian, Alpine and other distros are documented too. [primary] https://docs.liara.ir/mirrors/ubuntu/, https://docs.liara.ir/mirrors/about/
- **MobinHost**: `mirror.mobinhost.com` serves Debian and Ubuntu from Tehran. [community, via search result]
- apt verifies the archive's `Release` signatures with the Ubuntu or Debian keyring regardless of mirror, so a plain-HTTP mirror cannot inject packages unnoticed. Keep `Signed-By` pointing at the distro keyring. [primary, Liara example; standard apt behaviour]

## 2. Docker Hub mirrors inside Iran

All six registries below answer `/v2/` with `401` and a Bearer challenge. That is the normal registry handshake, and anonymous tokens are issued. [outside]

| Registry | Software (from headers) | What it mirrors | Operator documentation |
|---|---|---|---|
| `docker.arvancloud.ir` | ArvanCloud | Docker Hub | Not retrievable from outside Iran: `www.arvancloud.ir/fa/dev/docker` only redirects. Hostname is confirmed by the live endpoint and community tools. [gap] |
| `focker.ir` | Sotoon CDN | Docker Hub (default), `quay.io`, `gcr.io`, `registry.k8s.io`, **`ghcr.io`** via path prefix (`focker.ir/ghcr.io/...`) | [primary] https://focker.ir/. Sponsors MobinHost, Sotoon, ParsOps. Support via Telegram `@focker_support`. Hub cache refreshes "about every 6 hours". "Only public images are cached". Claims checksums are verified against Docker Hub. No SLA. |
| `docker-mirror.liara.ir` | Harbor | Docker Hub | [primary] https://docs.liara.ir/mirrors/docker/. `registry-mirrors` or prefix (`docker-mirror.liara.ir/nginx:1.31`). No limits stated. |
| `docker.iranserver.com` | Nexus 3.96.2 | Docker Hub | Listed by community tools. No operator doc found. [community] |
| `hub.hamdocker.ir` | JFrog Artifactory | Docker Hub | Commonly attributed to Hamravesh. Hamravesh's docs index lists a "Container Registry" product (https://docs.hamravesh.com/container-registry/introduction/), but the page is client-rendered and its content could not be read. Attribution unconfirmed. [gap] |
| `registry.docker.ir` | Nexus 3.59.0 | Docker Hub | Listed by community tools. No operator doc found. [community] |

Other hostnames named by community tools (https://github.com/Linuxmaster14/iran-docker, https://github.com/mamahoos/irdocker), not checked further: `docker.kernel.ir` (200 on `/v2/`, so no auth challenge), `docker.mobinhost.com` (200), `mirror2.chabokan.net` (200), `docker.haiocloud.com`, `hub.mecan.ir`, `hub.megan.ir` (no answer), `docker.nrp.co`, `mirrors.pardisco.co` (no answer), `docker.abrha.net`, `hub.atlantiscloud.ir`, and `mirror-docker.runflare.com` (no answer from the US). Runflare has no mirror documentation that could be found. [community] [outside]

### Digest check of our pinned images [outside, 2026-11-02]

Manifest-list digests (`Docker-Content-Digest`) from Docker Hub, compared with each mirror:

| Image | Docker Hub digest | Mirrors that returned the same digest |
|---|---|---|
| `postgres:18.6-bookworm` | `sha256:5c4783a8cc3f0074912164f94dfa1be4e043438f0f707cf968d7af9a0d31a2c8` | all six |
| `caddy:2.10.2-alpine` | `sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d` | all six |
| `rustfs/rustfs:1.0.1` | `sha256:1803faef57627e2d9c2e7d89d655d712ddded5389040054987163043fecb6a3c` | five (Liara returned 200 without a digest header) |
| `glitchtip/glitchtip:6.2.6` | `sha256:a3d8eb1b36c1e1603d55ab32711ea3dd8115874742a781a57391a62a16e0dff6` | all six |

### Integrity caveats

- A mirror is a third party in the supply chain. It could serve a different image for a tag, either maliciously or because its cache is stale (focker's 6-hour refresh). **Pin every base image by digest** (`image: caddy:2.10.2-alpine@sha256:4c6e…`). Docker verifies content against the digest, so a mirror can only fail a pull, not substitute one. Record the digests from Docker Hub (or from CI, which can reach Docker Hub), never from the mirror.
- With `registry-mirrors` set, the daemon silently tries the mirror first. With an image prefix (`focker.ir/postgres:…`), the mirror's hostname becomes part of the image reference in Compose. A digest-pinned reference makes both safe. The prefix form ties Compose files to one mirror. `registry-mirrors` keeps `compose.yaml` unchanged and lists several mirrors. [primary: Docker docs, Liara docs]
- None of the operators publish an SLA or rate limits. Plan for at least two mirrors.

## 3. GHCR (private images) and api.github.com

- GitHub: "GitHub previously secured a license from the U.S. Treasury Department's Office of Foreign Assets Control (OFAC)… The license we have secured includes all public and private services, for individuals and organizations, both free and paid." Location is "derived from a number of sources, including IP addresses and payment history." The page does not name Packages or the Container registry specifically. [primary] https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls
- GitHub blog, 2021-01-05 (updated 2022-09-21): "This includes all services for individuals and organizations, private and public, free and paid." [primary] https://github.blog/news-insights/policy-news-and-insights/advancing-developer-freedom-github-is-fully-available-in-iran/
- Government filtering: OONI Aug–Oct 2026 shows `github.com` 859/908 OK, `api.github.com` 465/477 OK and `raw.githubusercontent.com` 461/463 OK. There are no measurements for `ghcr.io` or `pkg-containers.githubusercontent.com`. [ooni]
- No report of a GHCR-specific Iran block was found. [gap] The probe must try an authenticated manifest **and** a blob download, because blobs are redirected to `pkg-containers.githubusercontent.com`.

### If GHCR is blocked: Iranian mirrors cannot carry our private images

- Liara's GHCR mirror: "replace `ghcr.io` with `ghcr-mirror.liara.ir`". `registry-mirrors` does not work for GHCR. The page says nothing about private images or authentication. [primary] https://docs.liara.ir/mirrors/ghcr/
- It is a Harbor proxy cache (`service="harbor-registry"`) [outside]. Harbor's proxy cache authenticates upstream with "the access account configured in a registry endpoint" that the Harbor admin creates. Client credentials are not passed through. [primary] https://goharbor.io/docs/main/administration/configure-proxy-cache/
- Measured: a public image (`linuxserver/nginx:latest`) resolved 200 through `ghcr-mirror.liara.ir`. Our private `default64bit/perfume-shop/app` returned `NOT_FOUND` ("repository ghcr/default64bit/perfume-shop/app not found"). [outside]
- `focker.ir/ghcr.io/...` also states it caches only public images. [primary] https://focker.ir/
- Making the packages public is excluded by decision 4 on #381.

Options, for the transport decision (not researched in depth):

1. **Direct `ghcr.io` pull**, if the probe shows it works. Keep a fallback ready.
2. **A pull-through cache or relay outside Iran** that holds the `read:packages` token, for example a `registry:2` proxy on a small foreign VPS. It is new infrastructure, it holds a credential, and it is subject to the same shutdowns.
3. **CI pushes to a private registry inside Iran** (for example a Hamravesh or ArvanCloud container-registry product, or a registry on the VPS itself). GitHub Actions runners would then need outbound access to an Iranian host, and a push credential would sit in GitHub secrets. Product details were not readable from outside Iran. [gap]
4. **`docker save` artifact transport** (an image tarball fetched from GitHub release assets or Actions artifacts over `api.github.com`/`objects.githubusercontent.com`). This keeps pull-based deploys if `api.github.com` works but `ghcr.io` does not.

## 4. npm, Corepack and Node 24

- Corepack ships with Node from 14.19.0 up to, but not including, 25.0.0, so Node 24 has it. `COREPACK_NPM_REGISTRY` "sets the registry base url used when retrieving package managers from npm" (default `https://registry.npmjs.org`). `COREPACK_ENABLE_NETWORK=0` with a pre-populated cache works offline. [primary] https://github.com/nodejs/corepack
- Liara npm mirror: `https://package-mirror.liara.ir/repository/npm/`. Its metadata for `pnpm@12.14.0` (our `packageManager` pin) has the same `sha512-wYum2HmT09Fky16JSPMrLAb…` integrity as registry.npmjs.org. [primary] https://docs.liara.ir/mirrors/npm/; [outside]
- No primary statement was found on whether `registry.npmjs.org`, `nodejs.org` or `deb.nodesource.com` geo-block Iran. [gap] One secondary 2026 blog claims npm *publishing* from Iran is blocked but anonymous reads work. [community] https://www.abhs.in/blog/iran-sanctions-developers-github-npm-blocked-2026
- Distro Node is too old: Ubuntu 26.04 `nodejs` 22.22.1, Ubuntu 24.04 18.19.1, Debian 13 20.19.2. [primary] packages.ubuntu.com, packages.debian.org
- So host Node 24 needs `nodejs.org`/NodeSource, which are unknown, or a copy from the `node:24` image via a Docker Hub mirror. **Moving `verify-deployment.mjs` and `backup-status` into the `tools` image removes host Node entirely.** This is the open item "Host Node/Corepack on the VPS" on #381.

## 5. Let's Encrypt and other CAs

### Policy (verified from the agreement PDFs)

- **SA v1.7 (2026-06-04)** added to §3.1 a warranty that the subscriber is not "(a) located in, organized under the laws of, or ordinarily resident in any country or territory that is the target of comprehensive U.S. sanctions…". [primary] https://letsencrypt.org/documents/LE-SA-v1.7-June-04-2026.pdf
- **SA v1.8 (2026-07-06, current)** removed that warranty from §3.1. It added §5 "Compliance with Applicable Laws": "If ISRG determines that You are a person or entity that is prohibited or restricted, under U.S. or other applicable sanctions and export control laws… ISRG may, without prior notice, decline to issue new Certificates, suspend or terminate services…" [primary] https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf, repository https://letsencrypt.org/repository/
- LE's announcement (2026-06-22) says v1.7's wording gave an "incomplete view of the relevant laws". It says v1.8 "does not change where or to whom Let's Encrypt issues certificates. Where we are legally permitted to issue certificates, we will continue to do so." It also says exemptions let it "issue certificates to non-governmental people and organizations" in comprehensively sanctioned countries. [primary] https://community.letsencrypt.org/t/updating-the-let-s-encrypt-subscriber-agreement-to-v1-8/248355
- Longstanding practice (2015): LE does not block a country's whole ccTLD, but restricts "various government owned and operated domains" of sanctioned countries. [primary-ish: early LE staff post] https://community.letsencrypt.org/t/certificates-for-us-sanctioned-countries/1223
- Conclusion: a privately owned `.com` shop on an Iranian IP is eligible under v1.8. The hosting IP's country is not an issuance criterion in any LE document found. [primary, inference]

### Reachability

- ACME API outbound: in 2021, when Iranian users saw the LE *website* (hosted on Netlify) fail, LE staff said "This should only be affecting our Web site, not our API." [primary, staff] https://community.letsencrypt.org/t/letsencrypt-org-not-accessible-from-iran/156871
- OONI Aug–Oct 2026: `letsencrypt.org` 336/455 OK, 115 anomalies, 1 confirmed block. The ACME API hostname is not in the test lists. [ooni]
- Validation inbound: LE validates from multiple network perspectives. The CA/B Forum requires at least 5 remote perspectives by the end of 2026, and LE "currently allow[s] one failure". LE's advice is not to geoblock validation traffic, and the locations change. [community wiki on LE forum] https://community.letsencrypt.org/t/multi-perspective-validation-geoblocking-faq/218158
- During the 2026 shutdown an Iranian operator reported that "servers hosted in Iran could not reach Let's Encrypt's APIs… and Let's Encrypt could not reach them" (2026-04-06). The community answer was that the WebPKI is not designed for a partially reachable Internet. Suggestions were DNS-01 with authoritative DNS outside Iran, or a proxy. [community] https://community.letsencrypt.org/t/irans-internet-outage-and-challenges-for-renewing-letsencrypt-certs/246416
- Shutdown history, 2026: near-total cutoff from Jan 8 (recovered from Jan 27). Second cutoff from Feb 28, partly restored May 26 after about 87 days. IPv4 announcements stayed up, "suggest[ing]… application filtering or whitelisting". [primary] https://blog.cloudflare.com/iran-internet-partially-restored-may-2026/. Whether datacenter networks such as AS59441 kept international access is not documented. [gap] (OONI has one AS59441 `telegram` measurement on 2026-04-27, inside the second shutdown, which passed. That is a hint, not evidence.)

### Renewal headroom

- LE today issues 90-day certificates with 30-day authorization reuse. The default `classic` profile moves to 64 days on 2027-02-10 and to 45 days on 2028-02-16. [primary] https://letsencrypt.org/2025/12/02/from-90-to-45/
- Caddy renews at about 2/3 of lifetime and retries with exponential backoff (max one day, for up to 30 days). If LE fails, by default it falls back to ZeroSSL, and it uses HTTP-01 (port 80) and TLS-ALPN-01 (port 443). [primary] https://caddyserver.com/docs/automatic-https
- **Our `Caddyfile` sets `issuer acme { ca https://acme-v02.api.letsencrypt.org/directory }` explicitly. That replaces Caddy's default issuer list, so there is no ZeroSSL fallback today.** [repo] `Caddyfile`
- Effective outage tolerance is therefore about 30 days today, about 21 days from Feb 2027 and about 15 days from Feb 2028. Both 2026 shutdowns exceeded the current figure.

### Alternative CAs

- **ZeroSSL**: ACME directory `https://acme.zerossl.com/v2/DV90`, 90-day certificates. It needs EAB credentials generated in a ZeroSSL account dashboard (or via its API). The contracting party is ZeroSSL GmbH under Austrian law, and the terms do not mention sanctions or export controls. [primary] https://zerossl.com/documentation/acme/, https://zerossl.com/documents/terms/. Whether ZeroSSL's upstream issuing CA restricts Iranian subscribers is not documented. [gap] It shares the same inbound-validation dependency.
- **Google Trust Services**: EAB keys are created per Google Cloud project (`gcloud publicca external-account-keys create`). [primary] https://docs.cloud.google.com/sdk/gcloud/reference/publicca/external-account-keys. Google "restricts access to some of its business services" in Iran. [primary, Workspace page] https://support.google.com/a/answer/2891389. An Iran-resident Cloud account is not a realistic route.
- **Buypass Go SSL**: new ACME accounts ended 2025-09-15, issuance ended in Oct 2025, and the service ends 2026-04-15. [community] https://blog.nashcom.de/nashcomblog.nsf/dx/buypass-stops-their-acme-based-services-end-of-october-2025.htm
- **DNS-01**: removes the inbound-validation leg, but needs a DNS provider API supported by a Caddy DNS plugin (a custom Caddy build) and still needs outbound ACME. The Hostiran DNS zone does not exist yet (#381 decision 9). Whether Hostiran DNS has an API was not researched. [gap]

## 6. Telegram Bot API

- Iran-wide, Aug–Oct 2026: OONI `telegram` test 12629 anomalies out of 13155. `web_connectivity` for `telegram.org`: 4051 confirmed blocks out of 6935. [ooni]
- AS59441 (Hostiran) specifically: OONI `telegram` test anomalous on every run from 2025-02 to 2025-08-16, then **OK on every run from 2025-08-27 to 2026-07-20**. `telegram.org` was confirmed blocked through 2025-08-15, then OK. The sample is small (one or a few probes, about 20 runs). It could reflect a change in Hostiran's filtering or a probe behind a tunnel. [ooni] https://api.ooni.io/api/v1/aggregation?probe_cc=IR&probe_asn=AS59441&test_name=telegram&since=2025-01-01&until=2026-11-01&axis_x=measurement_start_day
- Expect blocked until the probe shows otherwise. The proxy and relay designs are in `docs/research/telegram-bot-facts.md` on branch `research/telegram-bot-facts` (#215).

## 7. Endpoints worth probing from the VPS (#383)

For each, record DNS result, TCP connect, TLS handshake, HTTP status and the first bytes of any 403 body (to tell a vendor geo-block from a filter page). Run IPv4; Iran's IPv6 was "effectively zero" in 2026.

Docker Hub and Docker Inc.:
- `https://registry-1.docker.io/v2/` (expect 401 if reachable, 403 if geo-blocked)
- `https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/caddy:pull`
- `https://production.cloudflare.docker.com/` (blob CDN)
- `https://download.docker.com/linux/ubuntu/gpg` and `https://get.docker.com/`

Iranian Docker Hub mirrors (expect 401 with a Bearer challenge). Then fetch `/v2/library/caddy/manifests/2.10.2-alpine` with a token and compare against `sha256:4c6e91c6…e530d`:
- `https://docker.arvancloud.ir/v2/`
- `https://focker.ir/v2/`
- `https://docker-mirror.liara.ir/v2/`
- `https://docker.iranserver.com/v2/`
- `https://hub.hamdocker.ir/v2/`
- `https://registry.docker.ir/v2/`
- `https://mirror-docker.runflare.com/v2/` (no answer from the US)

GHCR / GitHub:
- `https://ghcr.io/v2/` (expect 401)
- `https://ghcr.io/token?scope=repository:default64bit/perfume-shop/app:pull&service=ghcr.io` with the `read:packages` token (basic auth), then an authenticated manifest GET **and one blob GET** (follows a redirect to `pkg-containers.githubusercontent.com`)
- `https://api.github.com/` (and `/repos/default64bit/Perfume-Shop` with the token)
- `https://objects.githubusercontent.com/` (release-asset/artifact downloads, for the tarball fallback)
- `https://ghcr-mirror.liara.ir/v2/` and `https://focker.ir/v2/ghcr.io/` (public-only; for completeness)

Package sources:
- `https://registry.npmjs.org/pnpm/12.14.0`
- `https://package-mirror.liara.ir/repository/npm/pnpm/12.14.0`
- `https://nodejs.org/dist/index.json`, `https://deb.nodesource.com/`
- `http://archive.ubuntu.com/ubuntu/dists/noble/Release`, `http://security.ubuntu.com/ubuntu/dists/noble-security/Release`
- `http://ubuntu.hostiran.ir/ubuntuarchive/dists/noble/Release`
- `http://linux-mirror.liara.ir/repository/ubuntu/dists/noble/Release`
- `https://mirror.iranserver.com/ubuntu/dists/noble/Release`
- `https://mirror.arvancloud.ir/docker-ce/linux/ubuntu/gpg` (503 from the US; may exist for Iranian clients)

Certificates:
- `https://acme-v02.api.letsencrypt.org/directory`
- `https://acme-staging-v02.api.letsencrypt.org/directory`
- `https://acme.zerossl.com/v2/DV90`
- Inbound check (cannot be done from the VPS itself): from a host outside Iran, `curl http://213.176.28.179/.well-known/acme-challenge/probe` and a TLS connect to `:443`. Better: a staging issuance (`acme-staging-v02`) once DNS points at the VPS, which exercises LE's real multi-perspective validation without touching production rate limits.

Other:
- `https://api.telegram.org/` (expect 404 JSON if reachable)

## 8. What could not be determined

- Anything measured from inside Iran or from AS59441, apart from OONI's small AS59441 sample. **#383 is the ground truth.**
- Whether `download.docker.com`, `ghcr.io`/`pkg-containers.githubusercontent.com`, `registry.npmjs.org`, `nodejs.org` and `deb.nodesource.com` geo-block Iranian IPs. No primary statements exist.
- ArvanCloud's own mirror documentation (it only redirects outside Iran), whether ArvanCloud runs a docker-ce apt mirror, and the content of Hamravesh's container-registry docs (client-rendered page).
- Who operates `hub.hamdocker.ir`, `docker.iranserver.com` and `registry.docker.ir`, beyond hostnames and headers.
- Whether Iranian datacenter networks keep international connectivity during national shutdowns.
- Whether Hostiran's DNS offers an API usable for DNS-01.
- Whether ZeroSSL's issuing CA restricts Iranian subscribers.
- Mirror rate limits and SLAs. None are published.

## Sources (all accessed 2026-11-02)

Primary:
- Docker Subscription Service Agreement — https://www.docker.com/legal/docker-subscription-service-agreement/
- Docker Engine install, Ubuntu — https://docs.docker.com/engine/install/ubuntu/
- Docker Hub mirror docs — https://docs.docker.com/docker-hub/image-library/mirror/
- GitHub and Trade Controls — https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls
- GitHub blog, "GitHub is fully available in Iran" (2021-01-05, upd. 2022-09-21) — https://github.blog/news-insights/policy-news-and-insights/advancing-developer-freedom-github-is-fully-available-in-iran/
- Let's Encrypt repository — https://letsencrypt.org/repository/
- LE SA v1.7 — https://letsencrypt.org/documents/LE-SA-v1.7-June-04-2026.pdf
- LE SA v1.8 and diff — https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026.pdf, https://letsencrypt.org/documents/LE-SA-v1.8-July-06-2026-diff.pdf
- LE announcement of v1.8 (2026-06-22) — https://community.letsencrypt.org/t/updating-the-let-s-encrypt-subscriber-agreement-to-v1-8/248355
- LE staff on the Iran website block (2021-07-31) — https://community.letsencrypt.org/t/letsencrypt-org-not-accessible-from-iran/156871
- LE staff on sanctioned countries (2015-09-24) — https://community.letsencrypt.org/t/certificates-for-us-sanctioned-countries/1223
- LE certificate-lifetime timeline (2025-12-02) — https://letsencrypt.org/2025/12/02/from-90-to-45/
- Caddy automatic HTTPS — https://caddyserver.com/docs/automatic-https
- ZeroSSL ACME docs and terms — https://zerossl.com/documentation/acme/, https://zerossl.com/documents/terms/
- gcloud publicca external-account-keys — https://docs.cloud.google.com/sdk/gcloud/reference/publicca/external-account-keys
- Google business-service availability — https://support.google.com/a/answer/2891389
- Corepack README — https://github.com/nodejs/corepack
- Harbor proxy cache — https://goharbor.io/docs/main/administration/configure-proxy-cache/
- Focker.ir — https://focker.ir/
- Liara mirrors — https://liara.ir/mirrors/, https://docs.liara.ir/mirrors/about/, /mirrors/docker/, /mirrors/ghcr/, /mirrors/ubuntu/, /mirrors/npm/
- Hamravesh docs index — https://docs.hamravesh.com/
- Launchpad Ubuntu mirrors — https://launchpad.net/ubuntu/+mirror/ubuntu.hostiran.ir-archive, https://launchpad.net/ubuntu/+mirror/mirror.iranserver.com-archive
- Package versions — https://packages.ubuntu.com/, https://packages.debian.org/
- Cloudflare, Iran partially restored (May 2026) — https://blog.cloudflare.com/iran-internet-partially-restored-may-2026/

Measurement data:
- OONI aggregation API, `probe_cc=IR`, Aug 1–Nov 1 2026, per domain (`web_connectivity`) and `telegram` test; `probe_asn=AS59441` 2025-05 to 2026-11 — https://api.ooni.io/api/v1/aggregation

Community / secondary:
- Docker forum, Russia block and quoted country list — https://forums.docker.com/t/docker-hub-is-not-accessible-from-russia/141678
- docker/hub-feedback #369 (Iranian 403 reports) — https://github.com/docker/hub-feedback/issues/369
- Docker forum, 403 on downloads — https://forums.docker.com/t/download-of-docker-client-returns-403-forbidden-html/52313
- LE community: multi-perspective/geoblocking FAQ — https://community.letsencrypt.org/t/multi-perspective-validation-geoblocking-faq/218158
- LE community: Iran outage and renewals (2026-04-06) — https://community.letsencrypt.org/t/irans-internet-outage-and-challenges-for-renewing-letsencrypt-certs/246416
- Mirror lists: https://github.com/Linuxmaster14/iran-docker, https://github.com/mamahoos/irdocker
- Buypass end of ACME — https://blog.nashcom.de/nashcomblog.nsf/dx/buypass-stops-their-acme-based-services-end-of-october-2025.htm
- npm/Iran blog (2026) — https://www.abhs.in/blog/iran-sanctions-developers-github-npm-blocked-2026
