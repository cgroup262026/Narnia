import time
import uuid

from app import GARMENT_FIELDS, Problem, bucket, endpoint, key, read, require, s3, string, system


@endpoint
def handler(user, claims, method, path, body):
    if method == "POST" and path == "/uploads":
        mime = body.get("type")
        require(mime in ("image/jpeg", "image/png"), "Use JPEG or PNG")
        require(body.keys() == {*GARMENT_FIELDS, "type"}, "Enter name, category, color, style and season")
        fields = {k: string(body[k]) for k in GARMENT_FIELDS}
        job = uuid.uuid4().hex
        source = f"source/{user}/{job}"
        system.put_item(Item=dict(key(user, "job#" + job), source=source, mime=mime, fields=fields,
                                  state="waiting", started=int(time.time())))
        post = s3.generate_presigned_post(bucket, source, Fields={"Content-Type": mime},
            Conditions=[{"Content-Type": mime}, ["content-length-range", 1, 3000000]], ExpiresIn=300)
        return {"id": job, **post}
    if method == "GET" and path.startswith("/jobs/"):
        row = read(user, "job#" + path[6:])
        require(row, "Unknown upload", 404)
        if row["state"] in ("waiting", "processing") and time.time() - int(row["started"]) > 600:
            return dict(state="failed", message="Upload or processing timed out", imageMode=None)
        return dict(state=row["state"], message=row.get("message", ""), imageMode=row.get("imageMode"))
    raise Problem(404, "Unknown route")
