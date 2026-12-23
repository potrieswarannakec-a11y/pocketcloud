# PocketCloud

Share compute, not your personal files. PocketCloud turns a Windows laptop into a private host for isolated desktop workspaces, paired with a fast, low-power web portal & Android PWA (no VPN required).

**Live Web Portal:** https://pocketcloud-eosin.vercel.app

## Repository Structure

```text
pocketcloud/
├── server.js            # Zero-dependency Windows Host Agent (scrypt auth, Email OTP, Docker)
├── start.bat            # Double-click Windows server launcher
├── PocketCloud-App.bat  # Standalone Windows app window launcher
├── public/              # Host Dashboard & Android Client UI
├── vercel-web/          # Production Vercel Web Portal & PWA
│   ├── vercel.json      # Clean URLs, security & cache headers
│   ├── api/health.js    # Serverless health endpoint
│   └── public/          # Overview, Connect, Setup Guide, Privacy Policy, icons, sw.js
└── .gitignore           # Excludes local data/, .env, and secrets
```

## Quick Start (Windows Host)

1. Install **Node.js 20+**.
2. Double-click `start.bat` (or `PocketCloud-App.bat`).
3. Open `http://localhost:8080/login` — the first account created becomes **Host Admin**.
4. Install **Docker Desktop** (with WSL 2) so workspaces launch real isolated Linux desktops with private per-client storage volumes.

## Internet Access Without a VPN (Cloudflare Tunnel)

```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:8080
```

Paste the generated `https://*.trycloudflare.com` URL into **https://pocketcloud-eosin.vercel.app/connect**.

## Real Email OTP Verification (Optional)

Set a free [Resend](https://resend.com) API key before starting `server.js`:

```powershell
$env:RESEND_API_KEY="re_your_key_here"
$env:FROM_EMAIL="PocketCloud <verify@yourdomain.com>"
node server.js
```

When `RESEND_API_KEY` is not set, PocketCloud runs in local console OTP mode (prints the 6-digit code in your terminal).
