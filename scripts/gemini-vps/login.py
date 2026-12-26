#!/usr/bin/env python3
"""
Signs the Google account of Google Gemini VPS in on this server and prints its gemini.google.com cookie, so the session
is born and used on the VPS alone (a cookie copied from the admin's own browser was signed out within hours, twice
after the admin closed the Gemini tab).

Runs real Google Chrome (not a Playwright build) on a virtual display with a persistent profile and drives it over
the DevTools port with Playwright (`~/gemini-login/.venv`). Chrome is closed afterwards, so only Gemini-FastAPI holds
the session.

Input, one JSON object on stdin (never argv, which other processes can read):
  {"mode": "otomatis" | "bantuan", "email": "...", "password": "...", "totp": "BASE32 key, optional",
   "remotePassword": "8 characters, bantuan only", "minutes": 20}
- otomatis: fills email, password and the authenticator code itself.
- bantuan: also shows the screen through noVNC (x11vnc on 127.0.0.1:5901, websockify on 127.0.0.1:6080, which nginx
  serves at /gemini-login/) so a person can finish a verification Google asks for; email and password are filled once.

Output, one JSON line on stdout: {"status": "ok", "cookie": "name=value; ..."} or
{"status": "needs_human" | "error", "message": "..."}. Never prints the password.
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import signal
import socket
import struct
import subprocess
import sys
import time
import urllib.request

HOME = os.environ.get("GEMINI_LOGIN_HOME") or os.path.expanduser("~/gemini-login")
PROFILE = os.path.join(HOME, "profile")
DISPLAY = ":99"
CDP = 9222
VNC = 5901
WEB = 6080
NOVNC = "/usr/share/novnc"
START = "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fgemini.google.com%2Fapp&hl=en"
GEMINI = "https://gemini.google.com/app"
AUTO_SECONDS = 150

processes: list[subprocess.Popen] = []


def answer(status: str, **fields) -> None:
    print(json.dumps({"status": status, **fields}), flush=True)


def totp(secret: str, at: float | None = None) -> str:
    """RFC 6238 code of an authenticator key, as Google Authenticator shows it."""
    key = secret.replace(" ", "").upper()
    key = base64.b32decode(key + "=" * (-len(key) % 8))
    counter = struct.pack(">Q", int((time.time() if at is None else at) // 30))
    digest = hmac.new(key, counter, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    return f"{(struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def cmdline(pid: int) -> str:
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as file:
            return file.read().replace(b"\0", b" ").decode(errors="replace")
    except OSError:
        return ""


def stop_leftovers() -> None:
    """A run the worker lost (restarted mid-login) can leave Chrome, Xvfb or the VNC pair behind; ours only."""
    lock = os.path.join(PROFILE, "SingletonLock")
    try:
        pid = int(os.readlink(lock).rsplit("-", 1)[1])
        if alive(pid) and PROFILE in cmdline(pid):
            os.kill(pid, signal.SIGKILL)
    except (OSError, ValueError, IndexError):
        pass
    for name in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        try:
            os.unlink(os.path.join(PROFILE, name))
        except OSError:
            pass
    try:
        with open(f"/tmp/.X{DISPLAY[1:]}-lock") as file:
            pid = int(file.read().strip())
        if alive(pid) and "Xvfb" in cmdline(pid):
            os.kill(pid, signal.SIGKILL)
            time.sleep(1)
    except (OSError, ValueError):
        pass
    for pid in [int(p) for p in os.listdir("/proc") if p.isdigit()]:
        line = cmdline(pid)
        if (f"-rfbport {VNC}" in line and "x11vnc" in line) or (f"127.0.0.1:{WEB}" in line and "websockify" in line):
            try:
                os.kill(pid, signal.SIGKILL)
            except OSError:
                pass


def spawn(args: list[str], **kwargs) -> subprocess.Popen:
    process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, start_new_session=True, **kwargs)
    processes.append(process)
    return process


def stop_all() -> None:
    for process in reversed(processes):
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except OSError:
            pass
    deadline = time.time() + 8
    for process in reversed(processes):
        try:
            process.wait(max(0.1, deadline - time.time()))
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except OSError:
                pass


def wait_port(port: int, seconds: float) -> bool:
    deadline = time.time() + seconds
    while time.time() < deadline:
        with socket.socket() as sock:
            sock.settimeout(0.5)
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.3)
    return False


def start_display(remote_password: str | None) -> None:
    os.makedirs(PROFILE, exist_ok=True)
    os.environ["DISPLAY"] = DISPLAY
    spawn(["Xvfb", DISPLAY, "-screen", "0", "1280x900x24", "-nolisten", "tcp"])
    time.sleep(1)
    spawn([
        "google-chrome", f"--user-data-dir={PROFILE}", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1",
        "--no-first-run", "--no-default-browser-check", "--lang=en-US", "--password-store=basic", "--disable-dev-shm-usage",
        "--window-position=0,0", "--window-size=1280,900", "--start-maximized", "about:blank",
    ])
    deadline = time.time() + 20
    while True:
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=1)
            break
        except Exception:
            if time.time() > deadline:
                raise RuntimeError("Chrome tidak mau menyala")
            time.sleep(0.5)
    if remote_password is not None:
        secret = os.path.join(HOME, ".vnc-sandi")
        with open(os.open(secret, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
            file.write(remote_password[:8] + "\n")
        # rm: makes x11vnc delete the file once it has read it.
        spawn(["x11vnc", "-display", DISPLAY, "-localhost", "-rfbport", str(VNC), "-passwdfile", f"rm:{secret}", "-forever", "-shared", "-quiet", "-noxdamage"])
        if not wait_port(VNC, 10):
            raise RuntimeError("x11vnc tidak mau menyala")
        spawn(["websockify", "--web", NOVNC, f"127.0.0.1:{WEB}", f"127.0.0.1:{VNC}"])
        if not wait_port(WEB, 10):
            raise RuntimeError("websockify tidak mau menyala")


async def visible(page, selector: str) -> bool:
    try:
        return await page.locator(selector).first.is_visible()
    except Exception:
        return False


async def signed_in(page) -> bool:
    """Signed in to gemini.google.com: the session cookie, and the page carries the token Gemini-FastAPI reads (SNlM0e)."""
    if not page.url.startswith("https://gemini.google.com/"):
        return False
    names = {cookie["name"] for cookie in await page.context.cookies(["https://gemini.google.com"])}
    if "__Secure-1PSID" not in names or "__Secure-1PSIDTS" not in names:
        return False
    try:
        return bool(await page.evaluate("() => !!(window.WIZ_global_data && window.WIZ_global_data.SNlM0e)"))
    except Exception:
        return False


async def cookie_header(page) -> str:
    cookies = await page.context.cookies(["https://gemini.google.com"])
    return "; ".join(f"{cookie['name']}={cookie['value']}" for cookie in cookies if cookie["value"])


async def heading(page) -> str:
    try:
        text = await page.locator("h1, h2").first.inner_text(timeout=1000)
        return " ".join(text.split())[:120]
    except Exception:
        return ""


async def click_text(page, *labels: str) -> bool:
    for label in labels:
        button = page.get_by_role("button", name=label, exact=True)
        try:
            if await button.count() and await button.first.is_visible():
                await button.first.click()
                return True
        except Exception:
            pass
    return False


class Stuck(Exception):
    """Google wants something only a person can give (a phone prompt, a captcha, a code without a key)."""


async def step(page, credentials: dict, done: set[str], fill_once: bool) -> None:
    """One look at the sign-in page and one action. `done` records what was filled, for bantuan's fill-once rule."""
    url = page.url
    body = ""
    try:
        body = (await page.inner_text("body", timeout=2000)).lower()
    except Exception:
        pass
    if "couldn’t find your google account" in body or "couldn't find your google account" in body or "couldn’t find this account" in body:
        raise Stuck("Google tidak menemukan akun dengan email ini")
    if "wrong password" in body:
        raise Stuck("Password salah menurut Google")
    if "this browser or app may not be secure" in body or "couldn’t sign you in" in body or "couldn't sign you in" in body:
        raise Stuck(f"Google menolak login otomatis: {await heading(page)}")
    if "wrong code" in body:
        raise Stuck("Kode 2FA salah. Cek kunci authenticator yang disimpan")

    if await visible(page, "#identifierId") and not (fill_once and "email" in done):
        await page.fill("#identifierId", credentials["email"])
        done.add("email")
        await page.keyboard.press("Enter")
        return
    chooser = page.locator(f'[data-identifier="{credentials["email"].strip().lower()}"]')
    if await chooser.count() and await chooser.first.is_visible() and "chooser" not in done:
        done.add("chooser")
        await chooser.first.click()
        return
    # The account chooser lists only accounts this profile signed in before (a person may have used another one
    # through Buka browser VPS), so without ours, go to the email field (seen 2026-12-26: stuck here for 150 s).
    other = page.get_by_text("Use another account", exact=True)
    if await other.count() and await other.first.is_visible() and "lain" not in done:
        done.add("lain")
        await other.first.click()
        return
    if await visible(page, 'input[name="Passwd"]') and not (fill_once and "password" in done):
        if not credentials.get("password"):
            raise Stuck("Password belum disimpan")
        await page.fill('input[name="Passwd"]', credentials["password"])
        done.add("password")
        await page.keyboard.press("Enter")
        return
    if await visible(page, 'input[name="totpPin"]') and not (fill_once and "totp" in done):
        if not credentials.get("totp"):
            raise Stuck("Google meminta kode 2FA, tapi kunci authenticator belum disimpan")
        await page.fill('input[name="totpPin"]', totp(credentials["totp"]))
        done.add("totp")
        await page.keyboard.press("Enter")
        return
    if "/challenge/selection" in url:
        option = page.locator('[data-challengetype="6"]')
        if credentials.get("totp") and await option.count() and "pilih-totp" not in done:
            done.add("pilih-totp")
            await option.first.click()
            return
        raise Stuck(f"Google meminta verifikasi: {await heading(page)}")
    if "/challenge/" in url and "/challenge/pwd" not in url and "/challenge/totp" not in url:
        raise Stuck(f"Google meminta verifikasi: {await heading(page)}")
    if await visible(page, "#captchaimg") or await visible(page, 'iframe[title*="recaptcha" i]'):
        raise Stuck("Google meminta captcha")
    # Prompts after a sign-in that succeeded: passkeys, recovery details, the home address, and the like.
    if "accounts.google.com" in url or "myaccount.google.com" in url or "gds.google.com" in url:
        if await click_text(page, "Not now", "Skip", "Cancel", "Remind me later", "No thanks", "Continue", "Done"):
            return
        names = {cookie["name"] for cookie in await page.context.cookies(["https://gemini.google.com"])}
        if "__Secure-1PSID" in names and "signin" not in url:
            await page.goto(GEMINI, timeout=45000)
            return


async def run(request: dict) -> None:
    from playwright.async_api import async_playwright

    helped = request.get("mode") == "bantuan"
    seconds = int(request.get("minutes") or 20) * 60 if helped else AUTO_SECONDS
    async with async_playwright() as playwright:
        browser = await playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}")
        context = browser.contexts[0]
        page = context.pages[0] if context.pages else await context.new_page()
        # A profile that is still signed in needs no password at all.
        try:
            await page.goto(GEMINI, timeout=45000)
            await page.wait_for_timeout(4000)
        except Exception:
            pass
        if not await signed_in(page):
            try:
                await page.goto(START, timeout=45000)
            except Exception:
                pass
        deadline = time.time() + seconds
        done: set[str] = set()
        stuck = ""
        visitor_looks = 0
        while time.time() < deadline:
            await page.wait_for_timeout(2500)
            page = context.pages[-1] if context.pages else page
            if await signed_in(page):
                await page.wait_for_timeout(4000)
                header = await cookie_header(page)
                await page.goto("about:blank")
                answer("ok", cookie=header)
                return
            if page.url.startswith("https://gemini.google.com/"):
                # Gemini shows a visitor a Sign in button: after a few looks, start the sign-in once more.
                visitor_looks += 1
                if visitor_looks >= 4 and "gemini" not in done:
                    done.add("gemini")
                    try:
                        await page.goto(START, timeout=45000)
                    except Exception:
                        pass
                continue
            visitor_looks = 0
            if stuck and helped:
                continue
            try:
                if request.get("email"):
                    await step(page, request, done, helped)
            except Stuck as reason:
                if not helped:
                    try:
                        await page.screenshot(path=os.path.join(HOME, "terakhir.png"))
                    except Exception:
                        pass
                    answer("needs_human", message=str(reason))
                    return
                stuck = str(reason)
            except Exception:
                # The page moved on while it was read; look again.
                pass
        try:
            await page.screenshot(path=os.path.join(HOME, "terakhir.png"))
        except Exception:
            pass
        where = await heading(page)
        if helped:
            answer("error", message=f"Waktu bantuan habis sebelum akun masuk{f': {stuck}' if stuck else ''}")
        else:
            answer("needs_human", message=f"Login belum selesai setelah {seconds} detik" + (f" (halaman: {where})" if where else ""))


def main() -> None:
    try:
        request = json.loads(sys.stdin.read() or "{}")
    except json.JSONDecodeError:
        answer("error", message="Masukan bukan JSON")
        return
    helped = request.get("mode") == "bantuan"
    if not helped and not (request.get("email") and request.get("password")):
        answer("error", message="Email dan password belum disimpan")
        return
    if request.get("totp"):
        try:
            totp(request["totp"])
        except Exception:
            answer("error", message="Kunci 2FA bukan kunci authenticator (base32) yang benar")
            return
    def interrupt(*_):
        raise KeyboardInterrupt()

    signal.signal(signal.SIGTERM, interrupt)
    try:
        stop_leftovers()
        start_display(request.get("remotePassword") if helped else None)
        asyncio.run(run(request))
    except KeyboardInterrupt:
        answer("error", message="Login dihentikan")
    except Exception as error:
        answer("error", message=f"Login gagal berjalan: {type(error).__name__}: {str(error)[:200]}")
    finally:
        stop_all()


if __name__ == "__main__":
    main()
