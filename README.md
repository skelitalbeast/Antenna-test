# Family Pie Contest

No dependencies: just Node 18 or newer.

## Run it on Railway

1. Make a GitHub repository and upload `server.js`, `index.html`, `package.json`, and this README.
2. In Railway, click **New Project**, choose **Deploy from GitHub repo**, and pick the repository.
3. Open the service and add a **Volume** (right-click the service, or use **+ New → Volume**). Set its mount path to `/data`.
4. Open **Variables** and add `DATA_DIR` = `/data`.
5. Go to **Settings → Networking → Generate Domain**. That link is the one you send to everyone.

Without the volume, votes are lost every time the app restarts.

## Optional variables

- `HOST_PIN`: sets the host PIN ahead of time. If you leave it out, the first person to open Host chooses the PIN.
- `SECRET_PASS`: sets the passphrase for the hidden panel ahead of time. Set this one so nobody else can claim it first.

## Run it on your own computer

```
node server.js
```

Then open http://localhost:3000.
