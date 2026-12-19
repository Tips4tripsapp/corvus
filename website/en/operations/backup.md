---
description: "Back up and restore Corvus: what lives in ./data, why the secrets folder matters, and how to download and restore a backup."
---

# Backup & restore

Everything Corvus needs lives in `./data`. **The most important part is `secrets/`**: it holds the
keys that decrypt MFA secrets and DNS tokens in the database.

## Download a backup

Open **Data retention → Backup & restore** and click **Download backup** (administrators, signed in
with a browser; API tokens can't download backups).
If your session has expired, the console asks you to sign in again. For other HTTP error responses
from the backup endpoint, the console displays an error message.

![Backup & restore](../img/backup.png){ .shot }

The file `corvus-backup-<version>-<time>.tar.gz` contains:

- `corvus.db`: a consistent copy of the settings database, taken while Corvus keeps running
- `secrets/`, `certs/` and `rules/`
- `manifest.json`: versions and a SHA-256 checksum for every file

Not included, because they are rebuilt or downloaded again: generated configuration versions,
traffic history, request logs, the country database and the entries of
[IP lists from a URL](../security/ip-lists.md#large-blocklists). After a restore those lists are
empty until they are downloaded again, automatically within about a minute.

!!! danger "The backup contains private keys"
    It includes certificate private keys and the data key. Store it encrypted and access-controlled.
    Every download is recorded in the audit log.

With PostgreSQL (`CORVUS_DB_URL`) the archive holds no database. Back the database up with
`pg_dump` and keep the dump together with the archive.

## Restore from the console

1. **Restore from a backup → Choose backup file → Upload and check** (at most 200 MB). The archive is
   verified (checksums, paths, database type) and a summary is shown.
2. **Restore on next restart** stages it. Nothing changes yet.
3. Restart the container:

    ```bash
    docker compose restart
    ```

On start, Corvus moves the current files to `./data/restore-backup-<time>/` and puts the backup in
their place. To roll back, stop the container and move those files back. If the staged files fail
their checks, the current state is kept and the files are moved to `./data/restore-failed-<time>/`
(see `docker compose logs`).

## Restore by hand { #restore-by-hand }

The archive layout is the data directory layout. On a new server, before the first start:

```bash
mkdir data && tar -xzf corvus-backup-….tar.gz -C data
docker compose up -d
```

## Move Corvus to a new server { #move-to-a-new-server }

The steps above restore the data. A full move also needs what lives outside it:

1. **Copy `docker-compose.yml` and its environment variables.** The backup holds neither. Check
   `CORVUS_ADMIN_HOSTS`, `CORVUS_DB_URL`, `PUID`/`PGID`, the published
   [stream ports](../proxy/streams.md#publish-the-port) and the networks of the services Corvus
   forwards to (see [Configuration](../reference/configuration.md)).
2. **Use the same Corvus image or a newer one.** Database migrations only go forward, so an older
   image cannot read a database that a newer one has changed (see
   [Upgrade](../getting-started/upgrade.md#go-back-to-the-previous-version)).
3. **Extract the backup into an empty `./data` before the first start**, as in
   [Restore by hand](#restore-by-hand). With the default compose file the container sets the owner
   of `./data` when it starts (`PUID`/`PGID`). With the
   [hardened compose file](../reference/hardened.md) (`user: "10001:10001"`) it does not, so set it
   yourself: `sudo chown -R 10001:10001 data`.
4. **With PostgreSQL, restore the `pg_dump` too.** The archive holds no database, and the console
   refuses a backup made with a different database engine.
5. **Make sure every forward target exists on the new server**: containers on a network shared with
   Corvus, services on the Docker host reachable at `127.0.0.1`, and other machines reachable from
   the new address (see [Forward targets](../proxy/proxy-hosts.md#forward-targets)).
6. **Switch DNS records and router port forwarding, then stop the old server.** Certificates come
   with the backup, so nothing has to be issued again. While both servers run, both renew the same
   certificates, which counts toward
   [Let's Encrypt's limits](../reference/troubleshooting.md#acme-rate-limited).

Traffic history, request logs and the entries of IP lists from a URL start empty (the lists are
downloaded again within about a minute). To keep history, stop Corvus on the old server and copy
the whole `./data` folder instead of using the archive.

If **Admin console allowed networks** (on the *Network* page) does not include your address on the
new network, start the container once with `CORVUS_ADMIN_ALLOW_ANY=1`, fix the list, and remove the
variable again.
