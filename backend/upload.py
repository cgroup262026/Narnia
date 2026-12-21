import time
import uuid

from app import GARMENT_FIELDS, Problem, bucket, endpoint, key, read, require, s3, string, system


@endpoint
def handler(user, claims, method, path, body):
    if method == "POST" and path == "/uploads":
        mime = body.get("type")
        require(mime in ("image/jpeg", "image/png"), "Use JPEG or PNG")
        started = int(time.time())
        if body.get("purpose") == "autofill":
            require(body.keys() == {"type", "purpose", "categories", "styles"} and mime == "image/jpeg")
            # The browser already has the catalog. Treat its lists as untrusted choice data.
            choices = {}
            for field in ("categories", "styles"):
                values = body[field]
                require(isinstance(values, list) and 1 <= len(values) <= 54)
                choices[field] = [string(value) for value in values]
            metadata = dict(purpose="autofill", choices=choices, expires=started+600)
        else:
            require(body.keys() == {*GARMENT_FIELDS, "type"}, "Enter name, category, color, style and season")
            metadata = dict(fields={k: string(body[k]) for k in GARMENT_FIELDS})
        job = uuid.uuid4().hex
        source = f"source/{user}/{job}"
        system.put_item(Item=dict(key(user, "job#" + job), source=source, mime=mime,
                                  state="waiting", started=started, **metadata))
        post = s3.generate_presigned_post(bucket, source, Fields={"Content-Type": mime},
            Conditions=[{"Content-Type": mime}, ["content-length-range", 1, 3000000]], ExpiresIn=300)
        return {"id": job, **post}
    if method == "GET" and path.startswith("/jobs/"):
        row = read(user, "job#" + path[6:])
        require(row, "Unknown upload", 404)
        if row.get("purpose") == "autofill":
            require(time.time() < row["expires"], "Autofill expired. Please try again.", 404)
            return dict(state=row["state"], message=row.get("message",""), suggestions=row.get("suggestions", {}))
        if row["state"] in ("waiting", "processing") and time.time() - int(row["started"]) > 600:
            return dict(state="failed", message="Upload or processing timed out", imageMode=None)
        return dict(state=row["state"], message=row.get("message", ""), imageMode=row.get("imageMode"))
    raise Problem(404, "Unknown route")
