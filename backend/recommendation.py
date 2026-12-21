from app import (ClientError, Problem, endpoint, garment, key, log, require,
                 rows, string, system)
from styling import ACCESSORIES, possible, validate


@endpoint
def handler(user, claims, method, path, body):
    if method == "POST" and path == "/recommendations":
        import models
        prefs = {k:string(body[k]) for k in ("occasion","weather","style","item") if body.get(k)}
        items = [garment(r) for r in rows(user, "item#")]
        anchor = prefs.get("item")
        roles = {i["id"]: i["role"] for i in items
                 if i["role"] and (i["role"] not in ACCESSORIES or i["id"] == anchor)}
        if anchor:
            require(any(i["id"] == anchor for i in items), "Unknown item", 404)
            require(anchor in roles, "Choose an item with a recognizable clothing category.")
        require(possible(set(roles.values()), roles.get(anchor)),
                "Add a top and a bottom, or a dress or jumpsuit. A selected top or bottom needs its matching half.")
        # Only send short, request-local IDs. Map them back before saving or displaying.
        aliases = {item_id: str(n) for n, item_id in enumerate(roles, 1)}
        catalog = [dict(id=aliases[i["id"]], **{k: i[k] for k in
                   ("role", "name", "color", "style", "season") if k in i})
                   for i in items if i["id"] in roles]
        if anchor:
            prefs["item"] = aliases[anchor]
        reserve("recommendations", 50)
        try:
            looks = models.recommend(catalog, prefs)
        except Exception as error:
            code = error.response["Error"]["Code"] if isinstance(error, ClientError) else type(error).__name__
            log.warning("stylist request failed: %s", code)
            raise Problem(502, "The stylist is unavailable. Please try later.") from error
        result = validate(looks, {aliases[k]: v for k, v in roles.items()}, prefs.get("item"))
        if not result:
            log.warning("No valid outfits in stylist response (%s)", type(looks).__name__)
            raise Problem(502, "No complete look matched your wardrobe. Try different preferences.")
        originals = {v: k for k, v in aliases.items()}
        for look in result:
            look["ids"] = [originals[k] for k in look["ids"]]
        return {"looks": result}
    raise Problem(404, "Unknown route")


def reserve(kind, limit):
    # Reserve before inference. An ambiguous network failure may still be billed.
    try:
        system.update_item(Key=key("SYSTEM", "usage#" + kind),
            UpdateExpression="ADD #used :one",
            ConditionExpression="attribute_not_exists(#used) OR #used < :limit",
            ExpressionAttributeNames={"#used":"used"},
            ExpressionAttributeValues={":one":1, ":limit":limit})
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise Problem(429, "Project " + kind + " allowance exhausted")
        raise
