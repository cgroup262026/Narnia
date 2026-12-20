"""Read the SAM routes and table bindings for local tests under moto only."""
import importlib
import os
import re
from pathlib import Path

import yaml


class Loader(yaml.SafeLoader):
    pass


Loader.add_multi_constructor("!", lambda loader, tag, node: loader.construct_scalar(node)
                             if isinstance(node, yaml.ScalarNode) else None)
template = yaml.load(Path("template.yaml").read_text(encoding="utf8"), Loader=Loader)
resources = template["Resources"]
tables = {name for name, spec in resources.items() if spec["Type"] == "AWS::DynamoDB::Table"}
variables = template["Globals"]["Function"]["Environment"]["Variables"]
bindings = {k:v for k,v in variables.items() if v in tables}
assert len(tables) == len(bindings) == 5
os.environ.update(bindings)
routes = {}


def setup():
    import app
    for table in tables:
        spec = resources[table]["Properties"]
        app.db.create_table(TableName=table, **{k:spec[k] for k in (
            "AttributeDefinitions", "KeySchema", "BillingMode")})
    for spec in resources.values():
        if spec["Type"] != "AWS::Serverless::Function":
            continue
        props = spec["Properties"]
        mod, name = props["Handler"].split(".")
        target = getattr(importlib.import_module(mod), name)
        for event in props["Events"].values():
            if event["Type"] == "HttpApi":
                route = event["Properties"]
                key = route["Method"], route["Path"]
                assert key not in routes
                routes[key] = target
    assert len(routes) == 15 and len(set(routes.values())) == 7


def invoke(event, context):
    method = event["requestContext"]["http"]["method"]
    for (verb, path), target in routes.items():
        if method == verb and re.fullmatch(path.replace("{id}", "[^/]+"), event["rawPath"]):
            return target(event, context)
    raise AssertionError((method, event["rawPath"]))
