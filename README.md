# Real-Debrid Status Checker

A mobile-friendly web app that shows whether your Real-Debrid account is currently **FREE** or **IN USE**. Useful when multiple people share a Real-Debrid account — simultaneous use from different IPs risks a ban.

**How it works:**
- A Cloudflare Worker acts as a secure proxy, hiding your RD token
- It polls the Real-Debrid API to detect active streaming via traffic delta and torrent status
- The GitHub Pages frontend checks the Worker every 15 seconds and plays a sound alert when the account becomes free

---

## Prerequisites

- [Cloudflare account](https://dash.cloudflare.com/sign-up) (free)
- [GitHub account](https://github.com) (free)
- Your Real-Debrid API token — get it at [real-debrid.com/apitoken](https://real-debrid.com/apitoken)

---

## Part 1 — Cloudflare Worker

### 1. Create the Worker

1. Go to **Cloudflare dashboard → Workers & Pages → Create**
2. Click **Start with Hello World**
3. Give it a name (e.g. `rd-status`)
4. In the code editor, delete everything and paste the contents of [`worker.js`](./worker.js)
5. Click **Deploy**
6. Copy the Worker URL — it looks like `https://rd-status.yourname.workers.dev`

### 2. Add your RD token as a secret

Your token is stored as an encrypted secret, never in the source code.

1. In your Worker, go to **Settings → Variables → Secrets**
2. Click **Add Secret**
   - Variable name: `RD_TOKEN`
   - Value: your Real-Debrid API token
3. Click **Encrypt & Save**

### 3. Set up Cloudflare KV (for traffic delta detection)

KV is a key-value store that lets the Worker remember the last traffic reading between polls — this is what makes the status update within seconds of someone stopping a stream.

**Create the namespace:**
1. In the Cloudflare dashboard, go to **Workers & Pages → KV** (left sidebar)
2. Click **Create a namespace**
3. Name it `rd-status` → click **Add**

**Bind it to your Worker:**
1. Go to your Worker → **Settings → Bindings**
2. Click **Add** → select **KV Namespace**
3. Set:
   - Variable name: `RD_KV` ← must be exactly this
   - KV Namespace: select `rd-status`
4. Click **Save**
5. Redeploy the Worker (go back to the editor and click Deploy again)

---

## Part 2 — GitHub Pages Frontend

### 1. Update the Worker URL in the frontend

Open `index.html` and replace the Worker URL placeholder:

```js
const WORKER_URL = "https://YOUR_WORKER_NAME.YOUR_SUBDOMAIN.workers.dev";
// → replace with your actual Worker URL from Part 1 Step 1
```

### 2. Update the CORS origin in the Worker

Open `worker.js` and replace the GitHub Pages URL:

```js
const allowedOrigins = [
  "https://YOUR_GITHUB_USERNAME.github.io",
];
// → replace with your actual GitHub username
```

Redeploy the Worker after this change.

### 3. Push to GitHub

Create a public repository (e.g. `rd-status`) and push both files:

```bash
git init
git add index.html worker.js README.md
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/rd-status.git
git push -u origin main
```

### 4. Enable GitHub Pages

1. In your repo, go to **Settings → Pages**
2. Under **Source**, select **Deploy from a branch**
3. Branch: `main`, folder: `/ (root)` → click **Save**

Your app will be live at:
```
https://YOUR_USERNAME.github.io/rd-status
```

---

## How the status detection works

The Worker uses two signals in parallel:

| Signal | What it detects |
|--------|----------------|
| **Traffic delta** | Compares total bytes transferred on your RD account between polls. If >500 KB moved in 15 seconds, someone is streaming. Clears within 15 seconds of stopping. |
| **Torrent status** | Checks if any torrent is actively `downloading`, `uploading`, `compressing`, or `queued` on your account. Catches non-cached content. |

Either signal being active → **IN USE**.

---

## Security

- Your RD token is stored as a Cloudflare encrypted secret — it never appears in source code or git history
- The Worker rejects requests from any origin other than your GitHub Pages URL
- The frontend has no access to your token at any point

---

## Add to Home Screen (mobile)

On iOS: open the page in Safari → Share → **Add to Home Screen**

On Android: open in Chrome → menu → **Add to Home Screen**
