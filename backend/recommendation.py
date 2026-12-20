from app import (ClientError, Problem, endpoint, garment, key, log, require,
                 rows, string, system, valid_ids)


@endpoint
def handler(user, claims, method, path, body):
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
