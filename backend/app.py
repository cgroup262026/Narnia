import json
import logging
import os
from functools import partial

from styling import NEW_ACCESSORIES, role

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

db = boto3.resource("dynamodb")
items = db.Table(os.environ["CLOTHING_ITEMS"])
outfits = db.Table(os.environ["OUTFITS"])
history = db.Table(os.environ["WEAR_HISTORY"])
categories = db.Table(os.environ["CATEGORIES"])
system = db.Table(os.environ["SYSTEM_DATA"])


def storage(record):
    prefix = record.partition("#")[0]
    return {"item": items, "look": outfits, "wear": history, "catalog": categories,
            "login": system, "blocked": system, "job": system, "usage": system}[prefix]


s3 = boto3.client("s3", config=Config(signature_version="s3v4"))
bucket = os.environ["BUCKET"]
log = logging.getLogger()
log.setLevel(logging.INFO)
DEFAULTS = {
    "categories": "Tops Bottoms Dresses Jumpsuits Outerwear Sweaters Shoes Bags Activewear".split() + list(NEW_ACCESSORIES),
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
    return storage(record).get_item(Key=key(user, record), ConsistentRead=True).get("Item", {})


def rows(user, prefix):
    args = dict(KeyConditionExpression=Key("pk").eq(user) & Key("sk").begins_with(prefix),
                ConsistentRead=True)
    while True:
        page = storage(prefix).query(**args)
        yield from page["Items"]
        if "LastEvaluatedKey" not in page:
            return
        args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def catalog():
    record = read("SYSTEM", "catalog")
    if not record:
        return DEFAULTS
    data = record["data"]
    # Extend previous catalogs until an admin explicitly saves the new list.
    if not record.get("accessoriesAdded"):
        names = {name.strip().lower() for name in data["categories"]}
        additions = [name for name in NEW_ACCESSORIES if name.lower() not in names]
        return dict(data, categories=data["categories"] + additions)
    return data


GARMENT_FIELDS = ("name", "category", "color", "style", "season")


def garment(row):
    data = row["data"]
    return dict({k: data[k] for k in GARMENT_FIELDS if k in data},
                id=row["sk"][5:], role=role(data), favorite=data.get("favorite", False))


def route(action, event):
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
    return action(user, claims, method, path, body)


def endpoint(action):
    return partial(handle, action)


def handle(action, event, context):
    status = 200
    try:
        result = route(action, event)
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
    require(isinstance(ids, list) and 1 <= len(ids) <= 6, "Choose up to six items")
    roles = []
    for item in ids:
        row = read(user, "item#" + string(item))
        require(row, "Unknown garment", 404)
        roles.append(role(row["data"]))
    require(len(set(ids)) == len(ids))
    return roles


def remove(user, record):
    row = read(user, record)
    require(row, "Item not found", 404)
    for look in rows(user, "look#"):
        if record[5:] in look["data"]["ids"]:
            ident = look["sk"][5:]
            db.meta.client.transact_write_items(TransactItems=[
                {"Delete": {"TableName": table.name, "Key": key(user, prefix + ident)}}
                for table, prefix in ((outfits, "look#"), (history, "wear#"))
            ])
    for name in ("source", "product"):
        if name in row:
            s3.delete_object(Bucket=bucket, Key=row[name])
    items.delete_item(Key=key(user, record))
