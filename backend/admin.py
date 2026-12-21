import os
import re
from datetime import datetime, timezone

import boto3

from app import (DEFAULTS, Problem, bucket, catalog, categories, endpoint, key,
                 remove, require, rows, s3, storage, string, system)


@endpoint
def handler(user, claims, method, path, body):
    if path == "/admin":
        groups = re.split(r'[\s,\[\]"]+', claims.get("cognito:groups", ""))
        require("Admins" in groups, "Administrators only", 403)
        return admin(user, method, body)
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
        categories.put_item(Item=dict(key("SYSTEM","catalog"),data=body,accessoriesAdded=True))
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
        system.delete_item(Key=marker)
    else:
        system.put_item(Item=marker)
        client.admin_disable_user(**args)
        if command == "delete":
            for row in list(rows(target,"item#")):
                remove(target,row["sk"])
            for prefix in ("job#", "look#", "wear#"):
                for row in rows(target,prefix):
                    if "source" in row:
                        s3.delete_object(Bucket=bucket,Key=row["source"])
                    storage(prefix).delete_item(Key=key(target,row["sk"]))
            client.admin_delete_user(**args)
    return {}
