# Runs Gemini-FastAPI's run.py with one route added: GET /carousely/usage, the Google account's remaining usage
# credits (the 5-hour and weekly windows of gemini.google.com's Usage limits) read again on each call, for the
# worker to show on Admin > Saluran gambar. Gemini-FastAPI reads them only when a client starts. Started by
# start.sh from the Gemini-FastAPI checkout; same key as the image route. No cookie or account name is returned.
import runpy

from fastapi import Depends

import app.main as gemini_main
from app.server.middleware import verify_gemini_api_key
from app.services import GeminiClientPool

_create_app = gemini_main.create_app


async def usage() -> dict:
    accounts = []
    for client in GeminiClientPool().clients:
        entry: dict = {"id": client.id, "signed_in": client.is_healthy() and not client.is_guest()}
        if entry["signed_in"]:
            try:
                await client._fetch_usage_info()
                await client._fetch_quota(flash=True)
            except Exception as error:  # what was read before stays in the client
                entry["error"] = type(error).__name__
        entry["usage"] = client.usage_info
        entry["quotas"] = [quota for key, quota in client.quotas.items() if key not in ("usage_info", "extra")]
        accounts.append(entry)
    return {"accounts": accounts}


def create_app():
    application = _create_app()
    application.add_api_route("/carousely/usage", usage, methods=["GET"], dependencies=[Depends(verify_gemini_api_key)])
    return application


gemini_main.create_app = create_app
runpy.run_path("run.py", run_name="__main__")
