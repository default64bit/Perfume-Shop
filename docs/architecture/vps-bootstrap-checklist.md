# VPS bootstrap checklist (human-run)

Audience: the owner, setting up the production VPS for the first time. Tracked by the wayfinder ticket
"Bootstrap the VPS: accounts, SSH, firewall, DNS and reachability probe" (#383) under the map #381.

| Fact | Value |
| --- | --- |
| VPS | Hostiran, Mashhad, `213.176.28.179` |
| Admin account | `kasra` (SSH key + `sudo` with password) |
| Deploy account | `deploy` (system user, no login, owns `/srv/perfume-shop`) |
| Domain | `peydaperfume.com` (registered via Hostiran; DNS served by ArvanCloud; CDN proxy off for every hostname) |
| Hostnames | `peydaperfume.com`, `www.peydaperfume.com`, `media.peydaperfume.com`, `errors.peydaperfume.com` |

Each step ends with a **Verify** line. Everything is re-checked at the end by two scripts:

- `scripts/ops/check-vps-bootstrap.sh`, run from your own computer (the agent can run it too).
- `scripts/ops/vps-probe.sh`, run on the VPS. It measures which outside services the VPS can reach.

Docker is **not** installed here. Installing it from Iran is decided in the ticket "How do images and Docker reach
the Iran VPS?" (#385), after the probe results are in.

> **Never paste a password, private key or token into an issue, a comment or a chat.** The script outputs are safe
> to paste: they contain no secrets.

---

## 0. Before you start

1. In the Hostiran client panel, confirm you can open the server's **web console (VNC/KVM)**. If an SSH or firewall
   mistake locks you out, that console is how you get back in. Note the root password Hostiran gave you.
2. Check the OS. Log in as root (`ssh root@213.176.28.179`) and run `cat /etc/os-release`. This checklist assumes
   **Ubuntu 24.04 LTS**. If it is something else, reinstall Ubuntu 24.04 from the panel now; the server is empty, so
   this is the cheapest moment. On Debian 12/13 the steps also work, but first run `apt install sudo`.

**Verify:** `cat /etc/os-release` prints `VERSION_ID="24.04"`.

## 1. Create an SSH key on your own computer

Run on **your computer**, not the VPS. Use a dedicated key for this server, and give it a passphrase when asked:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/peyda_vps -C "kasra@peyda-vps"
```

Add a host alias so that `ssh peyda` works. `~/.ssh/config` may not exist yet; this creates it if needed (it
must not be writable by others, or SSH ignores it) and appends the alias:

```bash
touch ~/.ssh/config && chmod 600 ~/.ssh/config
cat >> ~/.ssh/config <<'EOF'
Host peyda
    HostName 213.176.28.179
    User kasra
    IdentityFile ~/.ssh/peyda_vps
    IdentitiesOnly yes
EOF
```

**Verify:** `ls ~/.ssh/peyda_vps ~/.ssh/peyda_vps.pub` lists both files, and
`ssh -G peyda | grep -E '^(hostname|user|identityfile) '` prints `213.176.28.179`, `kasra` and the `peyda_vps` key.
`ssh peyda` itself only works after step 3.

## 2. Update the server and set basics (as root)

```bash
apt update && apt full-upgrade -y
hostnamectl set-hostname peyda-prod
timedatectl set-timezone UTC          # persisted timestamps are UTC; the app handles Asia/Tehran itself
apt install -y ufw fail2ban unattended-upgrades curl ca-certificates
dpkg-reconfigure -f noninteractive unattended-upgrades   # enables automatic security updates
reboot                                # if the upgrade installed a new kernel
```

If `apt update` hangs or fails on `archive.ubuntu.com`, switch to the IranServer mirror, then rerun the commands
above. The probe found it reachable; Hostiran's own mirror timed out.

```bash
sed -i 's|http://[a-z.]*archive.ubuntu.com/ubuntu|https://mirror.iranserver.com/ubuntu|; s|http://security.ubuntu.com/ubuntu|https://mirror.iranserver.com/ubuntu|' /etc/apt/sources.list.d/ubuntu.sources
```

**Verify:** `timedatectl` shows `Time zone: Etc/UTC` and `System clock synchronized: yes`.

## 3. Create your admin user `kasra` (as root)

```bash
adduser kasra                 # choose a strong password: it is your sudo password
usermod -aG sudo kasra
```

Then, from **your computer**, install your public key for `kasra`. This still uses a password, which is disabled in
step 5:

```bash
ssh-copy-id -i ~/.ssh/peyda_vps.pub kasra@213.176.28.179
```

**Verify (on your computer, in a NEW terminal):** `ssh peyda` logs you in without asking for the account password
(only the key passphrase, if you set one), and `sudo -v` then accepts your password.

## 4. Create the `deploy` service account (as kasra, with sudo)

`deploy` runs the automated deployments later. It has no password and no login shell, and nobody SSHes in as it.

```bash
sudo adduser --system --group --home /srv/perfume-shop --shell /usr/sbin/nologin deploy
sudo chmod 750 /srv/perfume-shop
```

It is added to the `docker` group only after Docker is installed (ticket #385). Membership in the `docker` group is
root-equivalent, which is why `kasra` is **not** added to it.

**Verify:** `getent passwd deploy` ends in `/srv/perfume-shop:/usr/sbin/nologin`, and
`stat -c '%U:%G %a' /srv/perfume-shop` prints `deploy:deploy 750`.

## 5. Harden SSH (as kasra)

**Keep your current SSH session open** until the new login is proven in a second terminal.

One line, no heredoc: heredocs pasted into a terminal can fail silently and leave the file unwritten. The file sorts
before Hostiran's `50-cloud-init.conf`, and sshd keeps the first value it reads for each setting, so these win over
the `PermitRootLogin yes`/`PasswordAuthentication yes` in Hostiran's main `sshd_config`:

```bash
printf '%s\n' 'PermitRootLogin no' 'PasswordAuthentication no' 'KbdInteractiveAuthentication no' 'PubkeyAuthentication yes' 'AllowUsers kasra' 'MaxAuthTries 3' | sudo tee /etc/ssh/sshd_config.d/00-hardening.conf && sudo sshd -t && sudo systemctl restart ssh
```

`sshd -t` must print nothing. If it prints an error, fix the file before restarting.

**Verify (in a NEW terminal on your computer):**

- `ssh peyda` still works.
- `ssh -o PubkeyAuthentication=no root@213.176.28.179` is refused with `Permission denied (publickey)`.
- On the VPS, `sudo sshd -T | grep -E '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication)'`
  prints `no` for all three.

## 6. Firewall (as kasra)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
sudo systemctl enable --now fail2ban    # default config protects sshd
```

Note for later: ports that Docker publishes bypass ufw. That is why the Compose files bind PostgreSQL, RustFS and
GlitchTip to `127.0.0.1` only, and only Caddy publishes 80/443. If the Hostiran panel also has a network firewall,
allow the same four rules there.

**Verify:** `sudo ufw status verbose` shows `Status: active`, `Default: deny (incoming)` and exactly the four ALLOW
rules (plus their v6 twins). `sudo fail2ban-client status sshd` shows the jail.

After Docker is installed, also install the TCP MSS clamp (`ops/systemd/mss-clamp.service`, see `vps-runbook.md`
section 1): the uplink MTU is 1400, and without the clamp HTTPS times out for visitors outside Iran.

## 7. DNS at ArvanCloud

The domain is registered through Hostiran, but Hostiran's name servers (`ns1/ns2.hostiran.net`) host no zone for it.
DNS is served by **ArvanCloud** instead. Arvan answers from inside Iran, so the shop keeps resolving for Iranian
customers during international shutdowns, and from servers abroad, which Let's Encrypt validation needs.

1. In the Arvan panel, add the domain `peydaperfume.com` and use its **DNS** service.
2. Add four **A** records, each with TTL 300 (raise it to 3600 once everything works). Set the **cloud/CDN
   proxy** per hostname as below. A proxied name resolves to Arvan's CDN addresses (`185.143.232.0/22`) instead of
   the VPS. Every hostname goes straight to the VPS with the proxy **off**: Caddy obtains certificates with the
   HTTP-01/TLS-ALPN-01 challenges, which a proxy would intercept (owner decision 2026-11-07, decision log).

   | Name | Type | Value | Proxy |
   | --- | --- | --- | --- |
   | `@` (apex) | A | `213.176.28.179` | off |
   | `www` | A | `213.176.28.179` | off |
   | `media` | A | `213.176.28.179` | off |
   | `errors` | A | `213.176.28.179` | off |

3. Arvan shows two name servers for the domain. In the Hostiran client area, open the domain's name-server settings
   and replace `ns1.hostiran.net`/`ns2.hostiran.net` with Arvan's two.
4. Do **not** add AAAA records unless the server has a working public IPv6 address: a dead AAAA record makes Let's
   Encrypt validation fail. Do not add a CAA record yet, because the certificate authority is not final.

**Verify (on your computer):** `dig +short NS peydaperfume.com @a.gtld-servers.net` lists Arvan's two name servers,
and `dig +short peydaperfume.com @1.1.1.1` prints exactly `213.176.28.179` (and the same for `www` and `errors`).
An answer starting with `185.143.` means the proxy is on, which is a mistake for every hostname. Public resolvers can lag by a few
minutes; the check script asks Google and Cloudflare.

## 8. Run the verification scripts

From the repository on **your computer**:

```bash
scripts/ops/check-vps-bootstrap.sh
```

Every line should be `PASS`. A `WARN` explains itself, and a `FAIL` names the step above to revisit. You can also
ask the agent to run this script: it only needs your SSH key, which your SSH agent unlocks for it.

Then measure what the VPS can reach (the script runs on the VPS without being copied there, and needs no sudo):

```bash
ssh peyda 'bash -s' < scripts/ops/vps-probe.sh
```

Paste the probe's whole output as a comment on ticket #383, or tell the agent to post it. Once both outputs are in
and every check passes, ticket #383 is resolved.

## 8a. Kavenegar SMS: templates, API key and IP allowlist (before the first production start)

Production sends the sign-in code and every order message through Kavenegar `verify/lookup` templates
(`.specs/notifications/spec.md`, "Production SMS provider: Kavenegar"). The app refuses to start in production without
the API key and every Persian template name. Do this in the Kavenegar panel (you), then fill `.env` (you).

1. **Enable the advanced (verification) service** on your Kavenegar account and finish its demo stage. Templates only
   work on an account that is past the demo stage.

   **Verify:** in the panel, creating a verification template is allowed (no "demo" or "not activated" notice).

2. **Create the 18 templates** under the verification service. Use the name and text from the table exactly: the name
   has English letters only (no spaces or `_`), and `%token`, `%token2` are Kavenegar's placeholders for the values
   the app sends. Each template waits for Kavenegar's approval. The Persian texts are the app's draft copy; if you
   change a text, change it in `SMS_TEMPLATES` (`shared/constants/notification-catalog.ts`) too, so the code and this
   table agree. The English templates are optional: an empty English slot sends that message with the Persian
   template and logs one warning at startup.

   | Template name | `.env` variable | Text |
   | --- | --- | --- |
   | `peydaOtpFa` | `NUXT_SMS_TEMPLATE_OTP_FA` | کد ورود شما: %token |
   | `peydaOtpEn` | `NUXT_SMS_TEMPLATE_OTP_EN` | Your sign-in code: %token |
   | `peydaOrderPaidFa` | `NUXT_SMS_TEMPLATE_ORDER_PAID_FA` | سفارش %token ثبت و تأیید شد. مبلغ پرداختی: %token2 تومان. |
   | `peydaOrderPaidEn` | `NUXT_SMS_TEMPLATE_ORDER_PAID_EN` | Order %token is confirmed. Paid: %token2 Toman. |
   | `peydaOrderShippedFa` | `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_FA` | سفارش %token ارسال شد. کد رهگیری: %token2. |
   | `peydaOrderShippedEn` | `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_EN` | Order %token has shipped. Tracking code: %token2. |
   | `peydaOrderShippedUntrackedFa` | `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_FA` | سفارش %token ارسال شد. |
   | `peydaOrderShippedUntrackedEn` | `NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_EN` | Order %token has shipped. |
   | `peydaOrderDeliveredFa` | `NUXT_SMS_TEMPLATE_ORDER_DELIVERED_FA` | سفارش %token تحویل‌شده ثبت شد. |
   | `peydaOrderDeliveredEn` | `NUXT_SMS_TEMPLATE_ORDER_DELIVERED_EN` | Order %token is marked delivered. |
   | `peydaCancellationApprovedFa` | `NUXT_SMS_TEMPLATE_CANCELLATION_APPROVED_FA` | لغو سفارش %token تأیید شد. بازگشت وجه شما در ادامه انجام می‌شود. |
   | `peydaCancellationApprovedEn` | `NUXT_SMS_TEMPLATE_CANCELLATION_APPROVED_EN` | Your cancellation of order %token was approved. Your refund follows. |
   | `peydaCancellationRejectedFa` | `NUXT_SMS_TEMPLATE_CANCELLATION_REJECTED_FA` | درخواست لغو سفارش %token پذیرفته نشد. دلیل را در بخش سفارش‌های من ببینید. |
   | `peydaCancellationRejectedEn` | `NUXT_SMS_TEMPLATE_CANCELLATION_REJECTED_EN` | Your cancellation request for order %token was declined. See the reason in your orders. |
   | `peydaRefundDetailsNeededFa` | `NUXT_SMS_TEMPLATE_REFUND_DETAILS_NEEDED_FA` | برای بازگرداندن وجه، شماره کارت یا شبا را در سفارش %token ثبت کنید. |
   | `peydaRefundDetailsNeededEn` | `NUXT_SMS_TEMPLATE_REFUND_DETAILS_NEEDED_EN` | Add your card or IBAN in order %token so the shop can send your money back. |
   | `peydaRefundCompletedFa` | `NUXT_SMS_TEMPLATE_REFUND_COMPLETED_FA` | مبلغ %token2 تومان برای سفارش %token بازگردانده شد. |
   | `peydaRefundCompletedEn` | `NUXT_SMS_TEMPLATE_REFUND_COMPLETED_EN` | We sent back %token2 Toman for order %token. |

   **Verify:** the panel lists all 18 names with the status approved, and every `.env` variable above that you want
   to use is set to its name (`grep -c '^NUXT_SMS_TEMPLATE_.*_FA=.' /srv/perfume-shop/shared/.env` prints `9`).

3. **Put the API key and provider in `.env`** (on the VPS, `/srv/perfume-shop/shared/.env`): `NUXT_SMS_PROVIDER=kavenegar`,
   `NUXT_KAVENEGAR_API_KEY=<key from the panel>`, and optionally `NUXT_KAVENEGAR_TIMEOUT_MS` (1000 to 60000, default 10000).
   Never paste the key into chat, an issue or a command line that is logged.

   **Verify:** `grep -c '^NUXT_KAVENEGAR_API_KEY=.' /srv/perfume-shop/shared/.env` prints `1`, and
   `grep '^NUXT_SMS_PROVIDER=' /srv/perfume-shop/shared/.env` prints `NUXT_SMS_PROVIDER=kavenegar`.

4. **Allowlist only the VPS address.** In the Kavenegar panel's security settings for API access, allow only
   `213.176.28.179` and no other address.

   **Verify:** on the VPS, a read-only account call succeeds; from your own computer, the same call is refused.

   ```bash
   read -rs -p "key: " K; echo
   curl -s -o /dev/null -w '%{http_code}\n' "https://api.kavenegar.com/v1/$K/account/info.json"; unset K
   ```

   On the VPS it prints `200`; from your own (non-allowlisted) computer it prints `416` or `429`.

5. **Smoke test (once, after the first deploy).** Send the sign-in code and one order message in both locales to your
   own phone and confirm each arrives (spec "Verification"). Until this passes, treat SMS as unverified.

---

## 9. Automatic deployment (LAST step, after Docker, `.env`, tokens and DNS)

Do this only when the first manual path is ready: Docker and `just` installed (#385), `deploy` in the `docker` group and logged in to GHCR (`/srv/perfume-shop/.docker/config.json`), `/srv/perfume-shop/shared/.env` complete with `DEPLOY_STATE_DIR=/srv/perfume-shop/shared/.deploy`, and DNS pointing at the VPS (proxy off). Enabling the timer is the final step; the first release it finds deploys automatically.

1. **GitHub token** (on github.com, as the repository owner): Settings, Developer settings, Fine-grained tokens. Repository access: only `default64bit/Perfume-Shop`. Permissions: Deployments read and write (Metadata read is added automatically). Choose an expiry (the poller and `just release-status` warn within 30 days of it). Paste it into the file below without echoing it, never into chat or a command line:

   ```bash
   sudo install -d -m 750 -o deploy -g deploy /srv/perfume-shop/shared /srv/perfume-shop/bin
   sudo -u deploy sh -c 'umask 077; read -rs -p "token: " t; echo; printf "%s\n" "$t" > /srv/perfume-shop/shared/github-deployments.token'
   ```

   **Verify:** `sudo stat -c '%U:%G %a' /srv/perfume-shop/shared/github-deployments.token` prints `deploy:deploy 600`.

2. **Install the poller and units** from a released tools image (use the SHA of any released commit; the registry login from the Docker step must work):

   ```bash
   SHA=<full commit sha>
   IMG=ghcr.io/default64bit/perfume-shop/tools:$SHA
   sudo -u deploy docker pull "$IMG"
   CID=$(sudo -u deploy docker create "$IMG")
   sudo -u deploy docker cp "$CID:/app/scripts/ops/autodeploy.sh" /srv/perfume-shop/bin/autodeploy
   sudo -u deploy docker cp "$CID:/app/ops/systemd" /tmp/perfume-systemd
   sudo -u deploy docker rm "$CID"
   sudo chmod 755 /srv/perfume-shop/bin/autodeploy
   sudo install -m 644 /tmp/perfume-systemd/perfume-autodeploy.service /tmp/perfume-systemd/perfume-autodeploy.timer /etc/systemd/system/
   rm -rf /tmp/perfume-systemd
   sudo systemctl daemon-reload
   ```

   **Verify:** `systemd-analyze verify /etc/systemd/system/perfume-autodeploy.service /etc/systemd/system/perfume-autodeploy.timer` prints nothing, and `sudo -u deploy /srv/perfume-shop/bin/autodeploy; echo $?` prints `0` and nothing else when no release is queued (or deploys the queued one, so run it only when you are ready).

3. **Enable the timer (last):**

   ```bash
   sudo systemctl enable --now perfume-autodeploy.timer
   ```

   **Verify:** `systemctl list-timers perfume-autodeploy.timer` shows a next run within 2 minutes, and `journalctl -u perfume-autodeploy --since '10 min ago'` shows only events (or nothing).

Pause automatic deployment at any time with `just autodeploy-pause` (and `just autodeploy-resume`). To stop it completely: `sudo systemctl disable --now perfume-autodeploy.timer`. Reading the journal and the outcome table are in the runbook, section 7.
