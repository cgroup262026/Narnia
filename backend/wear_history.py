from app import endpoint, require
from looks import list_looks, save


@endpoint
def handler(user, claims, method, path, body):
    require(path == "/history" and method in ("GET", "POST"), "Unknown route", 404)
    if method == "GET":
        return {"looks": [look for look in list_looks(user) if look["dates"]]}
    require("worn" in body and body.keys() <= {"ids", "occasion", "worn", "explanation"})
    return save(user, body)
