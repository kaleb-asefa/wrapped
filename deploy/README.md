# Deploying Rewind on a free Azure VM

Runs Rewind on one small Ubuntu server: Caddy (HTTPS) in front, the API and the web app as
systemd services that start on boot and restart if they crash.

```
browser ──https──▶ Caddy :443 ──/api/*──▶ API  127.0.0.1:8000  (uvicorn, DuckDB in /var/lib/rewind)
                              └──rest────▶ web  127.0.0.1:3000  (node .output/server)
```

| File | What it is |
| --- | --- |
| `setup-server.sh` | One-time server setup: swap, Caddy, Node 22, uv, the `rewind` user, services |
| `deploy.sh` | Run on your laptop: builds the web app, copies everything over, restarts |
| `rewind-api.service`, `rewind-web.service` | The two systemd services (memory limits sized for 1 GB) |
| `Caddyfile` | HTTPS and routing; `DOMAIN` is filled in by `setup-server.sh` |

## Sizing

The free **B2ats v2** VM (2 vCPU, 1 GB RAM) is enough for the soft launch. Measured with a heavy
10-year history (~220k plays): with the limits in `rewind-api.service` the API peaks around
430 MB and every page loads, slowest about 2 s. Uploads run one at a time. The 2 GB swap file
means a spike slows the site down instead of crashing it.

Before a big launch day (Show HN, Product Hunt), resize to **B2s (4 GB)** in the portal
(VM → Size; it reboots, data stays), and raise `WRAPPED_DUCKDB_MEMORY_LIMIT` to about `1500MB`
and `WRAPPED_DUCKDB_THREADS` to `4` in `rewind-api.service`, then redeploy.

## 1. Create the VM (Azure portal)

1. **Create a resource → Virtual machine.**
2. **Image:** Ubuntu Server 24.04 LTS, x64.
3. **Size:** `B2ats v2`. The portal marks the sizes that are free with your subscription.
4. **Authentication:** SSH public key, username `azureuser`. Download the key if the portal
   generates one, and keep it safe.
5. **Inbound ports:** allow SSH (22), HTTP (80), HTTPS (443).
6. **Disks:** pick the OS disk type and size that the free-services list covers (check
   *Subscriptions → your subscription → Free services* if unsure).
7. **Networking:** after creation, open the VM's public IP resource and set it to **Static**, so
   the address your domain points at never changes.
8. **Lock SSH down:** VM → Networking → the SSH (22) rule → Source: **My IP address**.
9. **Budget alert:** Cost Management → Budgets → add one (e.g. $5) so anything that isn't free
   (a public IP can cost a few dollars a month from the credit) emails you instead of
   surprising you.

## 2. Point your domain at it

At your domain registrar, add a DNS record:

| Type | Name | Value |
| --- | --- | --- |
| A | `@` (or a subdomain like `rewind`) | the VM's static public IP |

Wait until `nslookup your.domain` shows that IP (minutes to an hour). Caddy needs this to get the
HTTPS certificate.

## 3. Set up the server (once)

From the repo root on your laptop:

```bash
scp -r deploy azureuser@<server-ip>:~
ssh azureuser@<server-ip> 'sudo bash ~/deploy/setup-server.sh your.domain'
```

## 4. Deploy

From the repo root on your laptop (needs `rsync` and `ssh`):

```bash
deploy/deploy.sh azureuser@<server-ip> https://your.domain
```

It builds the web app with `VITE_SITE_URL` set (for the link preview card), copies the app,
installs Python packages and the service files, restarts both services and checks the home page. Run the same
command for every update.

Then paste your link into <https://www.opengraph.xyz/> or a WhatsApp/Discord chat to check the
preview card.

## Day to day

```bash
ssh azureuser@<server-ip>
systemctl status rewind-api rewind-web caddy     # running?
journalctl -u rewind-api -f                      # API logs (Ctrl-C to stop)
journalctl -u rewind-web -f                      # web logs
free -h                                          # memory and swap use
du -sh /var/lib/rewind                           # database size
```

- **Data** lives in `/var/lib/rewind/wrapped.duckdb`. Sessions idle for 30 days are deleted
  when the API starts. To back it up, stop the API first (`sudo systemctl stop rewind-api`),
  copy `wrapped.duckdb*`, then start it again.
- **Settings** are the `Environment=` lines in `deploy/rewind-api.service` (see
  `Backend/.env.example` for all `WRAPPED_*` options). Change them there and run `deploy.sh`;
  it reinstalls the service files.
- **Security updates:** Ubuntu installs them automatically (unattended-upgrades). Reboot now and
  then (`sudo reboot`); the services come back on their own.
