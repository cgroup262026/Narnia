import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

table = boto3.resource("dynamodb").Table(os.environ["TABLE"])
s3 = boto3.client("s3", config=Config(signature_version="s3v4"))
bucket = os.environ["BUCKET"]
log = logging.getLogger()
log.setLevel(logging.INFO)
DEFAULTS = {
    "categories": "Tops Bottoms Dresses Jumpsuits Outerwear Sweaters Shoes Bags Activewear".split(),
    "styles": "Casual Classic Elegant Formal Minimalist Streetwear Sporty Vintage Bohemian".split() + ["Business Casual"]
}


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def require(condition, message="Invalid request", status=400):
    if not condition:
        raise Problem(status, message)


def key(user, record):
    return {"pk": user, "sk": record}


def read(user, record):
    return table.get_item(Key=key(user, record), ConsistentRead=True).get("Item", {})


def rows(user, prefix):
    args = dict(KeyConditionExpression=Key("pk").eq(user) & Key("sk").begins_with(prefix),
                ConsistentRead=True)
    while True:
        page = table.query(**args)
        yield from page["Items"]
        if "LastEvaluatedKey" not in page:
            return
        args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def catalog():
    return read("SYSTEM", "catalog").get("data", DEFAULTS)


GARMENT_FIELDS = ("name", "category", "color", "style", "season")


def garment(row):
    data = row["data"]
    return dict({k: data[k] for k in GARMENT_FIELDS if k in data},
                id=row["sk"][5:], favorite=data.get("favorite", False))


def wardrobe(user):
    items = []
    for row in rows(user, "item#"):
        url = s3.generate_presigned_url("get_object", Params={
            "Bucket": bucket, "Key": row["product"]}, ExpiresIn=3600)
        items.append(dict(garment(row), image=url, imageMode=row.get("imageMode", "generated")))
    ids = {i["id"] for i in items}
    looks = [row["data"] for row in rows(user, "look#") if set(row["data"]["ids"]) <= ids]
    return dict(items=items, looks=looks, **catalog())


def route(event):
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    user = claims.get("sub")
    require(user and claims.get("token_use") == "id", "Sign in again", 401)
    require(not read("SYSTEM", "blocked#" + user), "Account blocked", 403)
    method = event["requestContext"]["http"]["method"]
    path = event["rawPath"]
    try:
        body = json.loads(event.get("body") or "{}")
    except ValueError:
        raise Problem(400, "Invalid JSON")
    require(isinstance(body, dict))
    if (method, path) == ("GET", "/wardrobe"):
        when = datetime.fromtimestamp(int(claims.get("auth_time", 0)), timezone.utc)
        stamp = "login#" + when.date().isoformat() + "#" + user + "#" + str(int(when.timestamp()))
        table.put_item(Item=dict(key("SYSTEM", stamp), expires=int(when.timestamp())+172800))
        return dict(wardrobe(user), name=claims.get("given_name", "User"))
    return actions(user, claims, method, path, body)


def handler(event, context):
    status = 200
    try:
        result = route(event)
    except Problem as error:
        status, result = error.status, {"error": str(error)}
    except Exception as error:
        code = error.response["Error"]["Code"] if isinstance(error, ClientError) else type(error).__name__
        log.error("request=%s error=%s", context.aws_request_id, code)
        status, result = 503, {"error": "Service unavailable. Please try later."}
    log.info("request=%s gateway=%s status=%s", context.aws_request_id,
             event.get("requestContext", {}).get("requestId"), status)
    return {"statusCode": status, "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(result, default=int)}
def string(value, length=80):
    require(isinstance(value, str) and 0 < len(value.strip()) <= length)
    return value.strip()


def valid_ids(user, ids):
    require(isinstance(ids, list) and 2 <= len(ids) <= 4, "Choose 2ג€“4 items")
    for item in ids:
        require(read(user, "item#" + string(item)), "Unknown garment", 404)
    require(len(set(ids)) == len(ids))


def remove(user, record):
    row = read(user, record)
    require(row, "Item not found", 404)
    for look in rows(user, "look#"):
        if record[5:] in look["data"]["ids"]:
            table.delete_item(Key=key(user, look["sk"]))
    for name in ("source", "product"):
        if name in row:
            s3.delete_object(Bucket=bucket, Key=row[name])
    table.delete_item(Key=key(user, record))


def actions(user, claims, method, path, body):
    if path == "/admin":
        groups = re.split(r'[\s,\[\]"]+', claims.get("cognito:groups", ""))
        require("Admins" in groups, "Administrators only", 403)
        return admin(user, method, body)
    if method == "POST" and path == "/uploads":
        mime = body.get("type")
        require(mime in ("image/jpeg", "image/png"), "Use JPEG or PNG")
        require(body.keys() == {*GARMENT_FIELDS, "type"}, "Enter name, category, color, style and season")
        fields = {k: string(body[k]) for k in GARMENT_FIELDS}
        job = uuid.uuid4().hex
        source = f"source/{user}/{job}"
        table.put_item(Item=dict(key(user, "job#" + job), source=source, mime=mime, fields=fields,
                                  state="waiting", started=int(time.time())))
        post = s3.generate_presigned_post(bucket, source, Fields={"Content-Type": mime},
            Conditions=[{"Content-Type": mime}, ["content-length-range", 1, 3000000]], ExpiresIn=300)
        return {"id": job, **post}
    if method == "GET" and path.startswith("/jobs/"):
        row = read(user, "job#" + path[6:])
        require(row, "Unknown upload", 404)
        if row["state"] in ("waiting", "processing") and time.time() - int(row["started"]) > 600:
            return dict(state="failed", message="Upload or processing timed out", imageMode=None)
        return dict(state=row["state"], message=row.get("message", ""), imageMode=row.get("imageMode"))
    if path.startswith("/items/"):
        record = "item#" + path[7:]
        if method == "DELETE":
            remove(user, record)
            return {}
        if method == "PATCH":
            require(body and body.keys() <= {*GARMENT_FIELDS, "favorite"})
            require(read(user, record), "Item not found", 404)
            names, values, changes = {"#d":"data"}, {}, []
            for i, (field, value) in enumerate(body.items()):
                if field == "favorite":
                    require(isinstance(value, bool))
                else:
                    value = string(value)
                names[f"#n{i}"] = field
                values[f":v{i}"] = value
                changes.append(f"#d.#n{i} = :v{i}")
            table.update_item(Key=key(user, record), ConditionExpression="attribute_exists(pk)",
                UpdateExpression="SET " + ", ".join(changes), ExpressionAttributeNames=names,
                ExpressionAttributeValues=values)
            return {}
    if method == "POST" and path == "/looks":
        import hashlib
        ids = body.get("ids")
        valid_ids(user, ids)
        occasion = string(body.get("occasion", "Casual"))
        ident = hashlib.sha256(json.dumps([sorted(ids), occasion]).encode()).hexdigest()
        record = "look#" + ident
        row = read(user, record)
        data = row.get("data", dict(ids=ids, occasion=occasion, favorite=False, dates=[]))
        if "favorite" in body:
            require(isinstance(body["favorite"], bool))
            data["favorite"] = body["favorite"]
        if "worn" in body:
            require(isinstance(body["worn"], bool))
            today = datetime.now(timezone.utc).date().isoformat()
            dates = set(data["dates"])
            (dates.add if body["worn"] else dates.discard)(today)
            data["dates"] = sorted(dates)
        table.put_item(Item=dict(key(user, record), data=data, version=uuid.uuid4().hex),
            ConditionExpression="attribute_not_exists(pk) OR #v = :old",
            ExpressionAttributeNames={"#v":"version"}, ExpressionAttributeValues={":old":row.get("version","")})
        return data
    if method == "POST" and path == "/recommendations":
        import models
        prefs = {k:string(body[k]) for k in ("occasion","weather","style","item") if body.get(k)}
        require("occasion" in prefs and "weather" in prefs, "Choose occasion and weather")
        items = [garment(r) for r in rows(user, "item#")]
        require(len(items) >= 2, "Not enough items")
        require(not prefs.get("item") or any(i["id"] == prefs["item"] for i in items), "Unknown item", 404)
        reserve("recommendations", 50)
        try:
            looks = models.recommend(items, prefs)
            require(isinstance(looks, list) and 1 <= len(looks) <= 3)
            result = []
            for look in looks:
                valid_ids(user, look["ids"])
                require("item" not in prefs or prefs["item"] in look["ids"])
                result.append(dict(ids=look["ids"], explanation=string(look["explanation"], 500)))
            return {"looks":result}
        except Exception as error:
            log.warning("recommendation failure=%s", type(error).__name__)
            raise Problem(502, "Unable to create a valid look. Please try later.")
    raise Problem(404, "Unknown route")


def admin(user, method, body):
    client = boto3.client("cognito-idp")
    pool = os.environ["POOL"]
    if method == "GET":
        users = []
        for page in client.get_paginator("list_users").paginate(UserPoolId=pool):
            for entry in page["Users"]:
                attrs = {a["Name"]:a["Value"] for a in entry["Attributes"]}
                users.append(dict(id=attrs["sub"], name=attrs.get("email",entry["Username"]),
                                  blocked=not entry["Enabled"]))
        today = datetime.now(timezone.utc).date().isoformat()
        return dict(users=users, logins=sum(1 for _ in rows("SYSTEM", "login#" + today)), **catalog())
    require(method == "POST")
    if "categories" in body or "styles" in body:
        require(body.keys() == DEFAULTS.keys())
        for values in body.values():
            require(isinstance(values, list) and 1 <= len(values) <= 50)
            require(len({string(v) for v in values}) == len(values))
        table.put_item(Item=dict(key("SYSTEM","catalog"),data=body))
        return {}
    target = string(body.get("id"))
    require(target != user and re.fullmatch("[0-9a-f-]{36}",target))
    args = dict(UserPoolId=pool, Username=target)
    command = body.get("action")
    require(command in ("block","unblock","delete"))
    client.admin_get_user(**args)
    marker = key("SYSTEM","blocked#" + target)
    if command == "unblock":
        client.admin_enable_user(**args)
        table.delete_item(Key=marker)
    else:
        table.put_item(Item=marker)
        client.admin_disable_user(**args)
        if command == "delete":
            for row in list(rows(target,"item#")):
                remove(target,row["sk"])
            for prefix in ("job#", "look#"):
                for row in rows(target,prefix):
                    if "source" in row:
                        s3.delete_object(Bucket=bucket,Key=row["source"])
                    table.delete_item(Key=key(target,row["sk"]))
            client.admin_delete_user(**args)
    return {}


def reserve(kind, limit):
    # Reserve before inference. An ambiguous network failure may still be billed.
    try:
        table.update_item(Key=key("SYSTEM", "usage#" + kind),
            UpdateExpression="ADD #used :one",
            ConditionExpression="attribute_not_exists(#used) OR #used < :limit",
            ExpressionAttributeNames={"#used":"used"},
            ExpressionAttributeValues={":one":1, ":limit":limit})
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise Problem(429, "Project " + kind + " allowance exhausted")
        raise
