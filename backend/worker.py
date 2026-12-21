import io
import os
import time
from datetime import datetime, timezone
from urllib.parse import unquote_plus

from PIL import Image, ImageOps

import cloudflare
from app import ClientError, Problem, bucket, key, log, read, require, s3, items, system


def normalize(row, etag):
    data = s3.get_object(Bucket=bucket, Key=row["source"], IfMatch='"' + etag + '"',
                         Range="bytes=0-3000000")["Body"].read()
    require(len(data) <= 3000000, "Image too large")
    with Image.open(io.BytesIO(data), formats=("JPEG","PNG")) as image:
        require(image.get_format_mimetype() == row["mime"] and image.width * image.height <= 20000000
                and not getattr(image,"is_animated",False), "Choose a single JPEG or PNG up to 20 MP")
        upright = ImageOps.exif_transpose(image)
        # Fresh pixels prevent EXIF, GPS and PNG text chunks from reaching either output.
        clean = Image.new("RGB", upright.size, "white")
        if "A" in upright.getbands() or "transparency" in upright.info:
            rgba = upright.convert("RGBA")
            clean.paste(rgba, mask=rgba.getchannel("A"))
        else:
            clean.paste(upright.convert("RGB"))
        return clean


def png(image):
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def reserve_photo():
    day = datetime.now(timezone.utc).date().isoformat()
    # Neither counter advances if the other limit is reached.
    updates = [{"Update": {
        "TableName": system.name, "Key": key("SYSTEM", record),
        "UpdateExpression": "ADD #used :one",
        "ConditionExpression": "attribute_not_exists(#used) OR #used < :limit",
        "ExpressionAttributeNames": {"#used": "used"},
        "ExpressionAttributeValues": {":one": 1, ":limit": limit},
    }} for record, limit in (("usage#photos", 500), ("usage#photos#" + day, 80))]
    system.meta.client.transact_write_items(TransactItems=updates)


def prepare_photo(original, category, job):
    arn = os.environ.get("CLOUDFLARE_SECRET_ARN")
    if arn:
        try:
            account, token = cloudflare.credentials(arn)
            reference = original.copy()
            reference.thumbnail((480, 480), Image.Resampling.LANCZOS)
            image = png(reference)
            reserve_photo()
            output = cloudflare.product(image, category, account, token)
            with Image.open(io.BytesIO(output), formats=("PNG", "JPEG", "WEBP")) as generated:
                if generated.size != (1024, 1024):
                    raise ValueError("Unexpected output size")
                return png(generated.convert("RGB")), "generated"
        except cloudflare.ContentRejected:
            raise
        except Exception as error:
            # Never log provider response bodies, request headers or the secret.
            reason = type(error).__name__
            if isinstance(error, cloudflare.ProviderError):
                reason = str(error)
            elif isinstance(error, ClientError):
                reason = error.response["Error"]["Code"]
            log.warning("job=%s fallback=original reason=%s", job, reason)
    # source/ expires after seven days. Store an independent, metadata-free copy.
    original.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
    return png(original), "original"


def autofill(row, etag, job_key):
    try:
        require(time.time()-int(row["started"]) < 360 and not read("SYSTEM","blocked#"+job_key["pk"]), "Upload expired")
        image = normalize(row, etag)
        image.thumbnail((768,768), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        image.save(buf, "JPEG", quality=85)
        account, token = cloudflare.credentials(os.environ["CLOUDFLARE_SECRET_ARN"])
        fields = cloudflare.suggest(buf.getvalue(), row["choices"], account, token)
        system.update_item(Key=job_key, UpdateExpression="SET #s=:ready, suggestions=:fields REMOVE choices",
                           ExpressionAttributeNames={"#s":"state"},
                           ExpressionAttributeValues={":ready":"ready",":fields":fields})
    except Exception as error:
        log.warning("autofill failed: %s", str(error) if isinstance(error, cloudflare.ProviderError) else type(error).__name__)
        system.update_item(Key=job_key, UpdateExpression="SET #s=:failed, #m=:message REMOVE choices",
                           ExpressionAttributeNames={"#s":"state","#m":"message"},
                           ExpressionAttributeValues={":failed":"failed",
                               ":message":"Autofill is unavailable. Try again or enter the details yourself."})
    finally:
        try:
            s3.delete_object(Bucket=bucket, Key=row["source"])
        except ClientError:
            log.warning("autofill cleanup deferred to bucket lifecycle")


def process(source, etag):
    prefix, user, job = source.split("/")
    job_key = key(user, "job#" + job)
    try:
        row = system.update_item(Key=job_key, ConditionExpression="#s = :w AND #k = :key",
            UpdateExpression="SET #s = :p", ExpressionAttributeNames={"#s":"state","#k":"source"},
            ExpressionAttributeValues={":p":"processing",":w":"waiting",":key":source},
            ReturnValues="ALL_NEW")["Attributes"]
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            log.info("job=%s status=duplicate",job)
            return
        raise
    if row.get("purpose") == "autofill":
        return autofill(row, etag, job_key)
    state, message = "failed", "Photo processing failed. Try another clear photo or contact support."
    try:
        require(time.time()-int(row["started"]) < 360 and not read("SYSTEM","blocked#"+user), "Upload expired")
        image = normalize(row, etag)
        data = dict(row["fields"], favorite=False)
        product = f"product/{user}/{job}.png"
        output, mode = prepare_photo(image, data["category"], job)
        s3.put_object(Bucket=bucket, Key=product, Body=output, ContentType="image/png")
        message = "Item saved" if mode == "generated" else "Item saved with your original photo."
        item = dict(key(user, "item#" + job), data=data, product=product, source=source, imageMode=mode)
        try:
            system.meta.client.transact_write_items(TransactItems=[
                {"ConditionCheck": {"TableName": system.name, "Key": key("SYSTEM", "blocked#" + user),
                                    "ConditionExpression": "attribute_not_exists(pk)"}},
                {"Put": {"TableName": items.name, "Item": item,
                         "ConditionExpression": "attribute_not_exists(pk)"}},
                {"Update": {"TableName": system.name, "Key": job_key,
                            "ConditionExpression": "#s = :processing",
                            "UpdateExpression": "SET #s=:ready, #m=:message, imageMode=:mode",
                            "ExpressionAttributeNames": {"#s": "state", "#m": "message"},
                            "ExpressionAttributeValues": {":processing": "processing", ":ready": "ready",
                                                          ":message": message, ":mode": mode}}}
            ])
        except ClientError as error:
            if error.response["Error"]["Code"] == "TransactionCanceledException" and not read(user, item["sk"]):
                s3.delete_object(Bucket=bucket, Key=product)
            raise
        log.info("job=%s status=ready mode=%s", job, mode)
        return
    except cloudflare.ContentRejected:
        state = "rejected"
        message = "The image service flagged this photo. Choose a different photo to save your item."
        try:
            s3.delete_object(Bucket=bucket, Key=source)
        except ClientError:
            log.warning("job=%s cleanup=deferred", job)
    except Problem as error:
        message = str(error)
    except Exception as error:
        code = error.response["Error"]["Code"] if isinstance(error, ClientError) else type(error).__name__
        log.error("job=%s error=%s",job,code)
    system.update_item(Key=job_key, ConditionExpression="#s=:processing",
        UpdateExpression="SET #s=:s, #m=:m", ExpressionAttributeNames={"#s":"state","#m":"message"},
        ExpressionAttributeValues={":s":state,":m":message,":processing":"processing"})
    log.info("job=%s status=%s",job,state)


def handler(event, context):
    for record in event["Records"]:
        obj = record["s3"]["object"]
        log.info("request=%s job=%s status=received",context.aws_request_id,obj["key"].split("/")[-1])
        process(unquote_plus(obj["key"]),obj["eTag"])
