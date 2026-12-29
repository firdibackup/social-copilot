# TikTok searcher

Finds TikTok videos for a topic and hands out their files, for the reels of admins and test accounts
(`src/lib/video/tiktok.ts`). It runs apart from the app on the web VPS: its own systemd service without an account,
without the app's keys, and without a way to the machine's other services or our other servers.

It reads only what TikTok shows to a visitor who isn't signed in, on pages its robots.txt leaves open (`/discover`,
`/tag`). No login, cookie, proxy or solved captcha. When TikTok refuses, or asks for proof
that a person is looking, it asks nothing for 30 minutes, then longer.

## Install

1. Google Chrome from Google's signed apt repository, with automatic security updates.
2. `/opt/carousely-tiktok/`, owned by root: `serve.mjs`, `chrome.mjs`, `film.mjs`, `rules.mjs`, and `yt-dlp` (the
   standalone Linux build; compare its SHA-256 with `SHA2-256SUMS` of the same release before it is copied there).
3. `carousely-tiktok.socket` and `carousely-tiktok.service` to `/etc/systemd/system/`, `systemctl daemon-reload`, then
   `systemctl enable --now carousely-tiktok.socket`. `SocketGroup` is who may ask.
4. `TIKTOK_SEARCH_SOCKET=/run/carousely-tiktok.sock` for the video process, and restart it. Without that line there is no
   TikTok anywhere.

Off again: remove the line and restart the video process, or `systemctl disable --now carousely-tiktok.socket carousely-tiktok.service`.

## Limits

Two pages and two downloads at a time, 20 more may wait, the rest are told it is full. An answer is kept 6 hours. One
video is at most 40 MB, 10 minutes and 45 seconds of downloading. Memory, CPU and network limits are in the `.service`
file; the addresses it may not reach are listed there too, ours included: add a new server of ours to that list. All it
writes goes to 400 MB of memory, so it can't fill the disk.

Not stopped: a program that broke into it could open a port of its own. systemd's `SocketBindDeny` does nothing in
Ubuntu's build, and Chrome doesn't start without `bind`. The cloud firewall keeps such a port shut from outside.

Every address in `ADMIN_EMAILS` and `VIDEO_TEST_EMAILS` must already have an account, because sign-up doesn't check that
an address is really yours.
