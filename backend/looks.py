"""Join a user's outfits and wear dates using the same deterministic look ID."""
import hashlib
import json
import uuid
from datetime import datetime, timezone

from app import db, history, items, key, outfits, read, require, rows, string, valid_ids


def saved_looks(user, owned):
    dates = {row["sk"][5:]: row["dates"] for row in rows(user, "wear#")}
    for row in rows(user, "look#"):
        data = row["data"]
        if set(data["ids"]) <= owned:
            yield dict(data, dates=dates.get(row["sk"][5:], []))


def list_looks(user):
    return saved_looks(user, {row["sk"][5:] for row in rows(user, "item#")})


def save(user, body):
    ids = body.get("ids")
    valid_ids(user, ids)
    occasion = string(body.get("occasion", "Casual"))
    ident = hashlib.sha256(json.dumps([sorted(ids), occasion]).encode()).hexdigest()
    record = "look#" + ident
    row = read(user, record)
    data = row.get("data", dict(ids=ids, occasion=occasion, favorite=False))
    dates = set(read(user, "wear#" + ident).get("dates", []))
    if "favorite" in body:
        require(isinstance(body["favorite"], bool))
        data["favorite"] = body["favorite"]

    # Serialize both edits on the outfit version. Never recreate a deleted look.
    writes = [{"ConditionCheck": {
        "TableName": items.name, "Key": key(user, "item#" + item),
        "ConditionExpression": "attribute_exists(pk)"
    }} for item in ids]
    put = {"TableName": outfits.name,
           "Item": dict(key(user, record), data=data, version=uuid.uuid4().hex),
           "ConditionExpression": "attribute_not_exists(pk)"}
    if row:
        put.update(ConditionExpression="#v = :old", ExpressionAttributeNames={"#v": "version"},
                   ExpressionAttributeValues={":old": row["version"]})
    writes.append({"Put": put})
    if "worn" in body:
        require(isinstance(body["worn"], bool))
        today = datetime.now(timezone.utc).date().isoformat()
        (dates.add if body["worn"] else dates.discard)(today)
        wear = key(user, "wear#" + ident)
        if dates:
            writes.append({"Put": {"TableName": history.name, "Item": dict(wear, dates=sorted(dates))}})
        else:
            writes.append({"Delete": {"TableName": history.name, "Key": wear}})
    db.meta.client.transact_write_items(TransactItems=writes)
    return dict(data, dates=sorted(dates))
