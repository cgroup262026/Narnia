"""Single-attempt FLUX image editing. Only the worker can read this secret."""
import base64
import http.client
import json
import re
import uuid

import boto3
from botocore.config import Config

MODEL = "@cf/black-forest-labs/flux-2-klein-4b"
MAX_RESPONSE = 12 * 1024 * 1024


class ContentRejected(Exception):
    pass


class ProviderError(Exception):
    pass


def credentials(arn):
    client = boto3.client("secretsmanager", config=Config(
        connect_timeout=3, read_timeout=5, retries={"total_max_attempts": 2}))
    secret = json.loads(client.get_secret_value(SecretId=arn)["SecretString"])
    account, token = secret["accountId"].strip(), secret["apiToken"].strip()
    if not re.fullmatch("[a-fA-F0-9]{32}", account) or not token or not token.isprintable():
        raise ProviderError("invalid_config")
    return account, token


def prompt(category):
    # Avoid sending names, free text, identity data or S3 URLs to Cloudflare.
    layout = {
        "Tops": "Keep the exact neckline, collar, sleeve length and hem. Lay sleeves naturally.",
        "Bottoms": "Preserve the waistband, rise, leg shape or skirt silhouette and hem.",
        "Shoes": "Keep the same number of shoes, soles, fastenings and orientation.",
        "Bags": "Preserve all handles, straps, pockets and hardware.",
        "Scarves": "Preserve the scarf pattern, weave and fringe.",
        "Hats": "Preserve the crown, brim and stitching.",
        "Belts": "Keep the buckle, strap and holes visible.",
        "Sunglasses": "Preserve the frame shape, temples and lens tint.",
    }.get(category, "Preserve the cut, closures, silhouette and length.")
    return ("Create a top-down flat-lay catalog photograph of the exact item in the reference. "
            "Remove the surrounding scene. Smooth distracting folds while keeping the original "
            "color, texture, proportions, seams, patterns, lettering and logos. "
            + layout + " Center the whole item with even margins on pure white. "
            "Use soft studio lighting and a subtle shadow. Do not add text or accessories.")


def decode(status, mime, body):
    if 200 <= status < 300 and mime.startswith("image/"):
        return body
    try:
        payload = json.loads(body)
    except ValueError:
        raise ProviderError("invalid_response") from None
    for error in payload.get("errors") or []:
        message = str(error.get("message", "")).lower()
        if str(error.get("code")) == "3030" or any(word in message for word in (
                "flagged", "moderation", "nsfw", "content policy", "unsafe content", "safety filter")):
            raise ContentRejected()
    if not 200 <= status < 300 or payload.get("success") is False or payload.get("errors"):
        raise ProviderError(f"http_{status}")
    encoded = payload.get("result", payload)["image"]
    return base64.b64decode(encoded.split(",", 1)[-1], validate=True)


def product(image, category, account, token):
    boundary = uuid.uuid4().hex
    fields = {"prompt": prompt(category), "width": "1024", "height": "1024"}
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
             for k, v in fields.items()]
    parts.extend([
        (f'--{boundary}\r\nContent-Disposition: form-data; name="input_image_0"; '
         'filename="item.png"\r\nContent-Type: image/png\r\n\r\n').encode(),
        image, f"\r\n--{boundary}--\r\n".encode()])
    conn = http.client.HTTPSConnection("api.cloudflare.com", timeout=90)
    try:
        conn.request("POST", f"/client/v4/accounts/{account}/ai/run/{MODEL}", b"".join(parts), {
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}"})
        response = conn.getresponse()
        body = response.read(MAX_RESPONSE + 1)
        if len(body) > MAX_RESPONSE:
            raise ProviderError("oversized_response")
        return decode(response.status, response.getheader("Content-Type", ""), body)
    finally:
        conn.close()
