# Deployment

The app needs no server. Run a hub if you want sync between phones, a copy of your data off the phone, or stronger document reading and answers.

## What the hub needs

- Any machine with Docker, 4 CPU cores and 8 GB of memory. No graphics card.
- About 6 GB of disk for images and models, plus your files.
- The phone must be able to reach it.

## Start it

```bash
cp .env.example .env            # then set ORIVYN_SECRET and POSTGRES_PASSWORD, each from: openssl rand -hex 32
bash scripts/fetch-models.sh    # about 1.4 GB, verified by checksum. Add --small for a smaller language model
docker compose up -d --build
curl http://127.0.0.1:8000/healthz
```

`{"ok":true,…}` means it is running. In the app open *Settings, Hub and AI*, enter the address and create an account. Then set `ORIVYN_ALLOW_SIGNUP=false` in `.env` and run `docker compose up -d` again.

## Reach it from the phone

| Where | How |
|---|---|
| Same home network | `ORIVYN_BIND=0.0.0.0` in `.env`. Enter `192.168.x.x:8000` in the app |
| Away from home, simplest | A private network such as WireGuard or Tailscale. Enter the hub's private address |
| Public internet | A reverse proxy with a certificate in front of port 8000, `ORIVYN_TRUST_PROXY=true`, and sign-up turned off |

The app refuses plain HTTP for public addresses.

Example for Caddy, which obtains a certificate by itself:

```
hub.example.com {
  reverse_proxy 127.0.0.1:8000
}
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `ORIVYN_SECRET` | none | At least 32 characters. Signs sessions and encrypts files. **Losing it makes stored files unreadable** |
| `POSTGRES_PASSWORD` | none | Database password inside the Docker network |
| `ORIVYN_ALLOW_SIGNUP` | `true` | Whether new accounts can be created |
| `ORIVYN_BIND` | `127.0.0.1` | Address the API is published on |
| `ORIVYN_TRUST_PROXY` | `false` | Read the client address from the proxy header |
| `ORIVYN_MAX_UPLOAD_MB` | `50` | Largest file |
| `ORIVYN_MAX_PAGES` | `300` | Longest document |
| `ORIVYN_SIGNUPS_PER_HOUR` | `10` | Per address |
| `ORIVYN_LLM_LANES` | `2` | Items the language model reads at once. Keep it below the number of server slots |
| `ORIVYN_LLM_URL`, `_MODEL`, `_API_KEY` | bundled server | Any OpenAI-compatible server |
| `ORIVYN_EMBED_URL`, `ORIVYN_EMBED_MODEL` | bundled server | The same for search by meaning |
| `ORIVYN_WHISPER_MODEL` | `ggml-base-q5_1.bin` | Path to a whisper.cpp model |
| `ORIVYN_LOCAL_AI_HOSTS` | the bundled ones | JSON list of hosts that belong to this installation. All others need consent from each user |

## Back up and restore

Three things belong together: the database, the files and `ORIVYN_SECRET`.

```bash
docker compose exec -T db pg_dump -U orivyn -Fc orivyn > orivyn.dump
docker run --rm -v orivyn_files:/data:ro -v "$PWD":/out alpine tar czf /out/orivyn-files.tgz -C /data .
```

To restore on an empty installation, with the same `ORIVYN_SECRET` in `.env`:

```bash
docker compose create --build
docker compose up -d --wait db
docker compose exec -T db pg_restore -U orivyn -d orivyn --clean --if-exists < orivyn.dump
docker run --rm -v orivyn_files:/data -v "$PWD":/in alpine sh -c "tar xzf /in/orivyn-files.tgz -C /data && chown -R 10001 /data"
docker compose up -d
```

Check that each step succeeds before the next. If the database step fails and the hub is started anyway, it starts empty. In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` before the two `docker run` commands and write `$(pwd -W)` instead of `$PWD`.

## Update

```bash
git pull && docker compose up -d --build
```

Database changes run before the new version starts. Back up first.

## Android app

`bash scripts/android.sh release` builds an APK for 64-bit ARM phones and x86 emulators. Without your own key it is signed with the public debug key. That is fine for your own phone and not suitable for a store. To sign it yourself, set these before building:

| Variable | Meaning |
|---|---|
| `ORIVYN_KEYSTORE` | Path to your keystore |
| `ORIVYN_KEYSTORE_PASSWORD`, `ORIVYN_KEY_ALIAS`, `ORIVYN_KEY_PASSWORD` | Its credentials |

Android only installs an update over an app signed with the same key. Make a backup in the app before switching keys.

## iOS

The app code is shared, but the native module for text recognition, PDF pages and audio conversion exists for Android only. An iOS build needs that module and has not been attempted.
