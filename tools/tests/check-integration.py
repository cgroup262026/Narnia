"""Run from repo root. Local HTTP adapter only, never uses deployed resources."""
import json, os, subprocess, sys, threading
from email.parser import BytesParser
from email.policy import default
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace
from unittest.mock import patch
from moto import mock_aws

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.abspath("backend"))
os.environ.pop("AWS_PROFILE", None)
os.environ.update(AWS_DEFAULT_REGION="us-east-1", AWS_EC2_METADATA_DISABLED="true",
                  BUCKET="integration-test-photos", POOL="mock",
                  CLOUDFLARE_SECRET_ARN="")
ctx = SimpleNamespace(aws_request_id="integration")
posts = {}

class Gateway(BaseHTTPRequestHandler):
    def end_headers(self):
        if hasattr(self.server, "site"):
            self.send_header("Access-Control-Allow-Origin", self.server.site)
            self.send_header("Access-Control-Allow-Headers", "authorization,content-type")
            self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def handle_api(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.path == "/mock-s3":
            msg = BytesParser(policy=default).parsebytes(
                b"Content-Type: " + self.headers["Content-Type"].encode() + b"\r\n\r\n" + body)
            parts = {part.get_param("name", header="content-disposition"):
                     part.get_payload(decode=True) for part in msg.iter_parts()}
            photo = parts.pop("file")
            fields = {k:v.decode() for k,v in parts.items()}
            key = fields["key"]
            assert fields == posts.pop(key)
            assert 0 < len(photo) <= 3000000
            tag = app.s3.put_object(Bucket=app.bucket, Key=key, Body=photo)["ETag"].strip('"')
            with patch("cloudflare.credentials",return_value=("local","mock")), patch("cloudflare.suggest",return_value={
                "name":"Blue Tee","category":"Tops","style":"Sporty","color":"Black","season":["Summer","Fall"]}):
                worker.handler({"Records":[{"s3":{"object":{"key":key,"eTag":tag}}}]}, ctx)
            self.send_response(204)
            self.end_headers()
            return
        token = self.headers.get("Authorization")
        if token not in ("Bearer one", "Bearer two"):
            self.send_error(401)
            return
        claims = {"sub":token.split()[1], "token_use":"id", "given_name":"Demo"}
        event = {"rawPath":self.path, "body":body.decode(),
                 "requestContext":{"http":{"method":self.command},
                                   "authorizer":{"jwt":{"claims":claims}}}}
        result = local_sam.invoke(event, ctx)
        if self.path == "/uploads" and result["statusCode"] == 200:
            fields = json.loads(result["body"])["fields"]
            posts[fields["key"]] = fields
            if hasattr(self.server, "site"):
                result["body"] = json.dumps(dict(json.loads(result["body"]),url=self.server.origin+"/mock-s3"))
        if self.path == "/wardrobe" and hasattr(self.server, "site"):
            import base64
            data = json.loads(result["body"])
            for item in data["items"]:
                key = app.read(claims["sub"],"item#"+item["id"])["product"]
                raw = app.s3.get_object(Bucket=app.bucket,Key=key)["Body"].read()
                item["image"] = "data:image/png;base64," + base64.b64encode(raw).decode()
            result["body"] = json.dumps(data)
        self.send_response(result["statusCode"])
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(result["body"].encode())

    do_GET = do_POST = do_PATCH = do_DELETE = handle_api

def model(prompt):
    data = json.loads(prompt[prompt.index('{"preferences":'):])
    return [{"ids":[i["id"] for i in data["items"][:2]], "explanation":"Test outfit"}]

with mock_aws():
    import local_sam
    local_sam.setup()
    import app, worker
    app.s3.create_bucket(Bucket=app.bucket)
    with HTTPServer(("127.0.0.1",0),Gateway) as server, patch("models.converse",side_effect=model):
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            if "--browser" in sys.argv:
                from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
                class Site(SimpleHTTPRequestHandler):
                    def __init__(self,*args):
                        super().__init__(*args,directory="frontend")
                    def do_GET(self):
                        if self.path == "/favicon.ico":
                            self.send_response(204)
                            self.end_headers()
                            return
                        if self.path == "/config.js":
                            self.send_response(200)
                            self.send_header("Content-Type","text/javascript")
                            self.end_headers()
                            config = dict(api=server.origin, region="test", clientId="test")
                            self.wfile.write(("window.NARNIA="+json.dumps(config)).encode())
                        else:
                            super().do_GET()
                    def log_message(self,*args):
                        pass
                with ThreadingHTTPServer(("127.0.0.1",0),Site) as site:
                    server.origin = f"http://127.0.0.1:{server.server_port}"
                    server.site = f"http://127.0.0.1:{site.server_port}"
                    threading.Thread(target=site.serve_forever,daemon=True).start()
                    try:
                        subprocess.run(["node","tools/tests/check-browser.cjs",server.site,server.origin],check=True,timeout=90)
                    finally:
                        site.shutdown()
            else:
                subprocess.run(["node","tools/tests/check-integration.cjs",str(server.server_port)],check=True,timeout=45)
        finally:
            server.shutdown()
