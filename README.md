# GCC-TBC Typing Practice Portal — By SURAJ PRAJAPATI

**Sumit & Samarth Computer Typing Institute**

A clean, ad-free GCC-TBC speed typing practice web application inspired by `gcctbc.pages.dev`, built with Node.js + SQLite (`node:sqlite`) and featuring a full Admin Passage Manager so **SURAJ PRAJAPATI** can easily add, edit, delete, import, and export passages.

## Features

- **4-Step Practice Setup (`/`)**: Choose Language (English / Marathi / Hindi), Speed (30 / 40 / 50 / 60 WPM), Mode (7-Minute Timed Exam or Stopwatch), and Random or Specific Passage.
- **Authentic Speed Practice Screen (`/:lang/:timed/:speed/`)**:
  - 5-second countdown screen before the passage unlocks.
  - Side-by-side Question & Answer panels with `Tab` key indentation support and copy/paste disabled.
  - Automatic 7-minute timer submission or open stopwatch mode, plus live word & WPM counter.
- **GCC-TBC Evaluation & Diff Report (`/result/`)**:
  - Word-level diff highlighting (`Green` = missed/expected, `Red` = extra/wrong).
  - Marks out of 40, PASS/FAIL (`> 16` marks = PASS), Net WPM, Accuracy %, and Mistake count.
- **Admin & Passage Manager (`/admin`)**:
  - Add new passages in English, Marathi, or Hindi at 30/40/50/60 WPM.
  - Edit, hide/activate, search, filter, or delete passages.
  - Bulk import `.json` or `.txt` files and export backups.
  - View recent student practice results.

- **Built-in Marathi & Hindi Remington GAIL Layout**: Works in browser without external ISM/Minism software, with toggle to System IME.
- **1-Click Portal ON / OFF (Band)**: Turn student access Online or Offline anytime from `/admin`.

## 1. 24/7 Cloud Hosting (Without Mobile Phone — Render.com)

1. Push this repo to GitHub (`blacknsk22-png/gcc-tbc-typing-app`).
2. On your PC browser, open <https://dashboard.render.com/> → **New +** → **Blueprint** (or **Web Service**), connect `blacknsk22-png/gcc-tbc-typing-app`.
3. Render automatically reads `render.yaml` (`node server.js`, health check `/api/health`).
4. From Render Dashboard on your PC, you can **Suspend** (Band) or **Resume** (Online) the server anytime, or use the **Turn Portal OFF / ON** button inside `/admin`.

## 2. Running & Stopping Directly on Windows PC

- Double-click `pc-server/Start-Typing-Server.bat` to start the server (`http://localhost:3005`).
- Double-click `pc-server/Stop-Typing-Server.bat` to stop (`band`) the server.
- Optional public HTTPS URL from PC: install `cloudflared` and run `pc-server/Start-Online-Tunnel.bat`.

## Running Locally (Termux / Linux / Mac)

```bash
cd /data/user/0/ai.antigem/files/home/.gemini/antigravity-cli/scratch/gcc-tbc-typing-app
pnpm start
```

- **Student Practice URL**: `http://localhost:3005`
- **Admin Portal URL**: `http://localhost:3005/admin`
- **Default Admin Login**: `admin` / `admin123` (recommended to change after first login from the Account tab)

## Running Tests

```bash
pnpm test
```
