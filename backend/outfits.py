from app import endpoint, require
from looks import list_looks, save


@endpoint
def handler(user, claims, method, path, body):
    if method == "GET" and path in ("/looks", "/favorites"):
        return {"looks": [look for look in list_looks(user)
                          if path == "/looks" or look["favorite"]]}
    require(method == "POST" and path == "/looks", "Unknown route", 404)
    return save(user, body)
