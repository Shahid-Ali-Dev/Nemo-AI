# backend/app/services/cloudinary_service.py
"""
Lightweight signed Cloudinary upload/delete helper using httpx (no extra SDK dependency).
Supports either:
  - CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET
  - OR CLOUDINARY_URL (cloudinary://<api_key>:<api_secret>@<cloud_name>)
"""
import hashlib
import re
import time
from urllib.parse import urlparse
import httpx
from app.core.config import settings


def _resolve_credentials() -> tuple[str, str, str] | None:
    cloud = (settings.CLOUDINARY_CLOUD_NAME or "").strip()
    key = (settings.CLOUDINARY_API_KEY or "").strip()
    secret = (settings.CLOUDINARY_API_SECRET or "").strip()
    if cloud and key and secret:
        return cloud, key, secret

    raw_url = (settings.CLOUDINARY_URL or "").strip()
    if raw_url.startswith("cloudinary://"):
        parsed = urlparse(raw_url)
        if parsed.hostname and parsed.username and parsed.password:
            return parsed.hostname, parsed.username, parsed.password
    return None


def is_cloudinary_configured() -> bool:
    return _resolve_credentials() is not None


def _sign_params(params: dict[str, str], api_secret: str) -> str:
    # Cloudinary signature: alphabetically sorted key=value joined by '&' + api_secret, SHA-1 hex
    to_sign = "&".join(f"{k}={params[k]}" for k in sorted(params.keys()))
    return hashlib.sha1(f"{to_sign}{api_secret}".encode("utf-8")).hexdigest()


def _safe_filename(name: str) -> str:
    base = re.sub(r"[^a-zA-Z0-9._-]+", "_", (name or "file").strip())
    return base[:100] or "file"


async def upload_bytes_to_cloudinary(
    file_bytes: bytes,
    filename: str,
    mime_type: str,
    folder: str = "nemo_ai/uploads",
) -> dict:
    creds = _resolve_credentials()
    if not creds:
        raise RuntimeError(
            "Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET (or CLOUDINARY_URL) to backend/.env."
        )
    cloud_name, api_key, api_secret = creds

    is_image = (mime_type or "").lower().startswith("image/")
    resource_type = "image" if is_image else "raw"
    safe_name = _safe_filename(filename)

    # For raw PDFs, keep extension in public_id so browsers/viewers treat the URL as a .pdf
    timestamp = str(int(time.time()))
    params_to_sign: dict[str, str] = {
        "folder": folder,
        "timestamp": timestamp,
    }
    if not is_image:
        stem_with_ext = f"{int(time.time() * 1000)}_{safe_name}"
        params_to_sign["public_id"] = stem_with_ext

    signature = _sign_params(params_to_sign, api_secret)

    upload_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/{resource_type}/upload"
    form_data = {
        **params_to_sign,
        "api_key": api_key,
        "signature": signature,
    }
    files = {"file": (safe_name, file_bytes, mime_type or "application/octet-stream")}

    async with httpx.AsyncClient(timeout=45.0) as client:
        res = await client.post(upload_url, data=form_data, files=files)

    if res.status_code != 200:
        detail = res.text[:240]
        try:
            err_msg = res.json().get("error", {}).get("message")
            if err_msg:
                detail = err_msg
        except Exception:
            pass
        raise RuntimeError(f"Cloudinary upload failed: {detail}")

    data = res.json()
    return {
        "url": data["secure_url"],
        "public_id": data["public_id"],
        "resource_type": resource_type,
        "mime_type": mime_type or ("image/jpeg" if is_image else "application/pdf"),
        "original_name": filename or safe_name,
        "size": int(data.get("bytes", len(file_bytes))),
        "format": data.get("format", ""),
        "storage": "cloudinary",
    }


async def delete_from_cloudinary(public_id: str, resource_type: str = "raw") -> bool:
    creds = _resolve_credentials()
    if not creds or not public_id:
        return False
    cloud_name, api_key, api_secret = creds

    rtype = "image" if resource_type == "image" else "raw"
    timestamp = str(int(time.time()))
    params_to_sign = {"public_id": public_id, "timestamp": timestamp}
    signature = _sign_params(params_to_sign, api_secret)

    destroy_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/{rtype}/destroy"
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(
            destroy_url,
            data={
                "public_id": public_id,
                "timestamp": timestamp,
                "api_key": api_key,
                "signature": signature,
            },
        )
    return res.status_code == 200
