from datetime import datetime, timezone

from app import (GARMENT_FIELDS, Problem, bucket, catalog, endpoint, garment, items,
                 key, read, remove, require, rows, s3, string, system)


def wardrobe(user):
    items = []
    for row in rows(user, "item#"):
        url = s3.generate_presigned_url("get_object", Params={
            "Bucket": bucket, "Key": row["product"]}, ExpiresIn=3600)
        items.append(dict(garment(row), image=url, imageMode=row.get("imageMode", "generated")))
    return items


@endpoint
def handler(user, claims, method, path, body):
    if method == "GET" and path == "/catalog":
        return catalog()
    if (method, path) == ("GET", "/wardrobe"):
        when = datetime.fromtimestamp(int(claims.get("auth_time", 0)), timezone.utc)
        stamp = "login#" + when.date().isoformat() + "#" + user + "#" + str(int(when.timestamp()))
        system.put_item(Item=dict(key("SYSTEM", stamp), expires=int(when.timestamp())+172800))
        return dict(items=wardrobe(user), name=claims.get("given_name", "User"))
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
            items.update_item(Key=key(user, record), ConditionExpression="attribute_exists(pk)",
                UpdateExpression="SET " + ", ".join(changes), ExpressionAttributeNames=names,
                ExpressionAttributeValues=values)
            return {}
    raise Problem(404, "Unknown route")
