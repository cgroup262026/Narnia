import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0,os.path.abspath("backend"))
os.environ.update(AWS_DEFAULT_REGION="us-east-1", POOL="mock", CLOUDFLARE_SECRET_ARN="test", BUCKET="narnia-test-data")
from moto import mock_aws
import boto3
with mock_aws():
    import local_sam
    local_sam.setup()
    import app
    def call(user, method="GET", path="/wardrobe", body=None, status=200, groups=""):
        event = {"rawPath":path,"requestContext":{"http":{"method":method},"authorizer":{"jwt":{
            "claims":{"token_use":"id","sub":user,"cognito:groups":groups}}}},"body":app.json.dumps(body or {})}
        result=local_sam.invoke(event,type("Ctx",(),{"aws_request_id":"test"})())
        assert result["statusCode"]==status,result
        return app.json.loads(result["body"])
    for (method,path), handler in local_sam.routes.items():
        event = {"rawPath":path, "requestContext":{"http":{"method":method},
                 "authorizer":{"jwt":{"claims":{"sub":"one", "token_use":"access"}}}}}
        assert handler(event, type("Ctx",(),{"aws_request_id":"test"})())["statusCode"] == 401
    call(None,status=401)
    assert call("one")["items"]==[]
    app.system.put_item(Item=app.key("SYSTEM","blocked#blocked-user"))
    call("blocked-user",status=403)
    for u in ("one","two"):
        app.items.put_item(Item=dict(app.key(u,"item#"+u*11),data={"name":u,"category":"Bottoms"},product=u))
    for u in ("one","two"):
        assert [i["name"] for i in call(u)["items"]]==[u]
    print("Wardrobe isolation OK")
    import worker, io, cloudflare, base64
    from unittest.mock import patch
    from PIL import Image
    secrets=boto3.client("secretsmanager")
    secrets.create_secret(Name="test",SecretString=app.json.dumps({"accountId":"a"*32,"apiToken":"test-only"}))
    app.s3.create_bucket(Bucket=app.bucket)
    call("two","PATCH","/items/"+"one"*11,{"favorite":True},404)
    call("two","DELETE","/items/"+"one"*11,status=404)
    call("two","GET","/admin",status=403,groups="[NotAdmins]")
    call("one","POST","/uploads",{"type":"text/plain"},400)
    fields = dict(name="Shirt", category="Tops", color="Blue", style="Formal", season="Winter, Fall")
    upload = dict(fields, type="image/png")
    call("one","POST","/uploads",dict(upload,name="a"*81),400)
    for field in fields:
        call("one","POST","/uploads",{k:v for k,v in upload.items() if k!=field},400)
        call("one","POST","/uploads",dict(upload, **{field:" "}),400)
    call("one","POST","/uploads",dict(upload,description="unexpected"),400)
    def start(payload=upload):
        post = call("one","POST","/uploads",payload)
        buf = io.BytesIO()
        Image.new("RGB",(600,800),"blue").save(buf,"JPEG" if payload["type"]=="image/jpeg" else "PNG")
        source=post["fields"]["key"]
        tag=app.s3.put_object(Bucket=app.bucket,Key=source,Body=buf.getvalue())["ETag"].strip('"')
        return post["id"],source,tag
    def state(job):
        return call("one","GET","/jobs/"+job)["state"]
    analysis = dict(type="image/jpeg",purpose="autofill",categories=["Custom Tops"],styles=["Custom Style"])
    call("one","POST","/uploads",dict(analysis,styles=[]),400)
    call("one","POST","/uploads",dict(analysis,name="Not allowed"),400)
    with patch("cloudflare.http.client.HTTPSConnection") as conn, patch("cloudflare.product") as flux:
        response=conn.return_value.getresponse.return_value
        response.status=200
        result=dict(name="Black V Neck T-Shirt",category="Custom Tops",style="Custom Style",color="Black",
                    season=["Spring","Summer","Invalid","Spring"],description="discard")
        response.read.return_value=app.json.dumps({"choices":[{"message":{"content":app.json.dumps(result)}}]}).encode()
        for status in (200,429,200):
            response.status=status
            job,source,tag=start(analysis)
            assert state(job)=="waiting"
            worker.process(source,tag)
            worker.process(source,tag)
            call("two","GET","/jobs/"+job,status=404)
            data=call("one","GET","/jobs/"+job)
            if status==200:
                assert data["state"]=="ready" and data["suggestions"]==dict(
                    name=result["name"],category="Custom Tops",style="Custom Style",color="Black",season=["Summer","Spring"]),data
            else:
                assert data["state"]=="failed" and not data["suggestions"]
            assert not app.read("one","item#"+job)
            assert not app.s3.list_objects_v2(Bucket=app.bucket,Prefix=source)["KeyCount"]
        assert conn.return_value.request.call_count==3
        method,url,body,headers=conn.return_value.request.call_args.args
        payload=app.json.loads(body)
        assert url.endswith("/ai/v1/chat/completions") and payload["model"]==cloudflare.VISION_MODEL
        uri=payload["messages"][0]["content"][1]["image_url"]["url"]
        assert Image.open(io.BytesIO(base64.b64decode(uri.split(",")[1]))).size==(576,768)
        assert "test-only" not in body and not app.read("SYSTEM","usage#photos")
        flux.assert_not_called()
    print("Autofill isolation, retries, catalog, cleanup and model request OK")
    job,source,tag=start()
    generated=worker.png(Image.new("RGB",(1024,1024),"red"))
    with patch("models.converse") as chat, patch("cloudflare.product",return_value=generated) as product:
        worker.process(source,tag)
        worker.process(source,tag)
        assert state(job)=="ready" and product.call_count==1
        chat.assert_not_called()
        assert Image.open(io.BytesIO(product.call_args.args[0])).size==(360,480)
        assert call("one","GET","/jobs/"+job)["imageMode"]=="generated"
        assert app.read("one","item#"+job)["data"] == dict(fields,favorite=False)
        item = next(i for i in call("one")["items"] if i["id"] == job)
        assert "description" not in item and item["season"]==fields["season"]
    call("two","GET","/jobs/"+job,status=404)
    call("one","PATCH","/items/"+job,{"favorite":True})
    ids=["one"*11,job]
    call("one","POST","/looks",{"ids":ids,"favorite":True,"worn":True})
    assert call("one",path="/looks")["looks"][0]["dates"]
    assert call("two",path="/favorites")["looks"] == []
    assert call("one",path="/favorites")["looks"][0]["favorite"]
    assert call("one",path="/statistics")["periods"]["This Month"]["wears"] == 1
    call("one","POST","/looks",{"ids":ids,"favorite":False})
    assert not call("one",path="/favorites")["looks"]
    assert call("one",path="/history")["looks"][0]["dates"]
    call("one","POST","/history",{"ids":ids,"worn":False})
    assert not call("one",path="/history")["looks"]
    for _ in range(2):
        call("one","POST","/history",{"ids":ids[::-1],"worn":True})
    assert call("one",path="/statistics")["periods"]["All Time"]["wears"] == 1
    call("two","POST","/history",{"ids":ids,"worn":True},404)
    from datetime import datetime, timezone
    wear = next(app.rows("one", "wear#"))
    wear["dates"] = ["2025-10-31", "2025-11-01", "2025-12-31", "2026-01-01"]
    app.history.put_item(Item=wear)
    with patch("usage_stats.datetime") as clock:
        clock.now.return_value = datetime(2026,1,2,tzinfo=timezone.utc)
        periods = call("one",path="/statistics")["periods"]
        assert [periods[k]["wears"] for k in ("This Month","Last Month","Last 3 Months","All Time")] == [1,1,3,4]
        assert periods["All Time"]["counts"] == {i:4 for i in ids}
    prefs=dict(occasion="Work",weather="Cold")
    with patch("models.recommend",return_value=[dict(ids=["1","2"],explanation="Nice")]) as rec:
        assert call("one","POST","/recommendations",prefs)["looks"][0]["ids"]==ids[::-1]
        rec.return_value=[dict(ids=[job,"two"*11],explanation="Bad")]
        call("one","POST","/recommendations",prefs,502)
    def closet(user, *categories):
        for index,category in enumerate(categories,1):
            app.items.put_item(Item=dict(app.key(user,"item#test"+str(index)),
                                         data=dict(name=category,category=category),product="sample"))
    with patch("models.recommend") as rec, patch("recommendation.reserve") as reserve:
        for category in ("Shoes","Tops","Bottoms","Bags","Outerwear"):
            closet(category,category,category)
            call(category,"POST","/recommendations",{},400)
        reserve.assert_not_called()
        rec.assert_not_called()
        closet("solo","Dresses")
        rec.return_value = dict(ids=[1],explanation="One piece")
        solo = call("solo","POST","/recommendations")["looks"][0]
        assert solo["ids"]==["test1"]
        call("solo","POST","/history",dict(solo,worn=True))
        assert call("solo",path="/history")["looks"][0]["explanation"]=="One piece"
        closet("five","Shoes","Bottoms","Outerwear","Tops","Bags","Sweaters","Shoes","Jumpsuits","Bottoms")
        def suggestion(*ids):
            return dict(ids=list(ids),explanation="Style advice")
        rec.return_value = [suggestion(4,2),suggestion(1,4,5,2),suggestion(1,4,2,8),
                            suggestion(1,6,4,2),suggestion(7,1,2),suggestion(7,1),
                            suggestion(1,2,3,4),suggestion(4,3,2,1)]
        result = call("five","POST","/recommendations",dict(item="test4"))["looks"]
        assert len(result)==1 and result[0]["ids"]==["test4","test3","test2","test1"]
        assert "bag" not in {item["role"] for item in rec.call_args.args[0]}
        assert rec.call_args.args[1]=={"item":"4"}
        call("five","POST","/looks",dict(result[0],favorite=True))
        call("five","POST","/history",dict(ids=result[0]["ids"],worn=True))
        for path in ("/favorites","/history"):
            assert call("five",path=path)["looks"][0]["explanation"]=="Style advice"
        rec.return_value = [suggestion(7,1),suggestion(2,1,4)]
        assert len(call("five","POST","/recommendations",dict(weather="Cold"))["looks"])==2
        closet("six","Tops","Bottoms","Outerwear","Shoes","Scarves","Hats","Belts","Scarves","Sunglasses")
        rec.return_value = [suggestion(1,2,4,5),suggestion(4,3,2,1)]
        result = call("six","POST","/recommendations")["looks"]
        assert len(result)==1 and result[0]["ids"]==["test1","test3","test2","test4"]
        assert len(rec.call_args.args[0])==4
        rec.return_value = [suggestion(4,3,2,1),suggestion(4,3,2,1,5)]
        result = call("six","POST","/recommendations",dict(item="test8"))["looks"]
        assert len(result)==1 and result[0]["ids"]==["test1","test3","test2","test8","test4"]
        assert len(rec.call_args.args[0])==5 and rec.call_args.args[1]["item"]=="5"
        result[0]["ids"].append("test6")
        call("six","POST","/looks",dict(result[0],favorite=True))
        call("six","POST","/history",dict(result[0],worn=True))
        for invalid in ([1,2,4,5,8],[1,2,4,5,6,7],[1,2,3,4,5,6,9]):
            call("six","POST","/looks",dict(ids=["test"+str(i) for i in invalid],favorite=True),400)
    print("Optional preferences, outfit validation, ordering and stylist notes OK")
    call("one","DELETE","/items/"+job)
    assert not call("one",path="/looks")["looks"]
    assert not list(app.rows("one","wear#"))
    assert not list(app.rows("one","look#"))
    def check_original(job, source):
        jobdata=call("one","GET","/jobs/"+job)
        assert jobdata["state"]=="ready" and jobdata["imageMode"]=="original",jobdata
        app.s3.delete_object(Bucket=app.bucket,Key=source)
        row=app.read("one","item#"+job)
        assert row["data"]==dict(fields,favorite=False)
        data=app.s3.get_object(Bucket=app.bucket,Key=row["product"])["Body"].read()
        assert Image.open(io.BytesIO(data)).getpixel((0,0))==(0,0,255)
        assert not any(i["id"]==job for i in call("two")["items"])
    with patch("cloudflare.http.client.HTTPSConnection") as connection:
        response=connection.return_value.getresponse.return_value
        response.getheader.return_value="application/json"
        response.status=400
        response.read.return_value=b'{"errors":[{"code":3030,"message":"Your output has been flagged"}]}'
        job,source,tag=start()
        worker.process(source,tag)
        worker.process(source,tag)
        assert state(job)=="rejected" and not app.read("one","item#"+job)
        assert app.s3.list_objects_v2(Bucket=app.bucket,Prefix=source)["KeyCount"]==0
        assert connection.call_count==1
        response.status=429
        response.read.return_value=b'{"errors":[{"code":3036}]}'
        job,source,tag=start()
        worker.process(source,tag)
        check_original(job,source)
        response.status=200
        response.read.return_value=app.json.dumps({"result":{"image":base64.b64encode(generated).decode()}}).encode()
        job,source,tag=start()
        worker.process(source,tag)
        assert app.read("one","item#"+job)["imageMode"]=="generated"
        method,url,body,headers=connection.return_value.request.call_args.args
        assert method=="POST" and url.endswith("flux-2-klein-4b")
        assert b'input_image_0' in body and b'neckline' in body and b'test-only' not in body
        assert headers["Authorization"]=="Bearer test-only"
    for failure in [TimeoutError, ValueError]:
        job,source,tag=start()
        with patch("cloudflare.product",side_effect=failure):
            worker.process(source,tag)
            check_original(job,source)
    day=worker.datetime.now(worker.timezone.utc).date().isoformat()
    daily="usage#photos#"+day
    assert app.read("SYSTEM",daily)["used"]==6
    app.system.put_item(Item=dict(app.key("SYSTEM",daily),used=80))
    with patch("cloudflare.product") as product:
        job,source,tag=start()
        worker.process(source,tag)
        check_original(job,source)
        assert app.read("SYSTEM","usage#photos")["used"]==6
        product.assert_not_called()
    print("Upload, duplicate, recommendation, deletion, auth and error checks OK")
    import recommendation
    recommendation.reserve("test",1)
    try:
        recommendation.reserve("test",1)
        raise AssertionError("limit did not apply")
    except app.Problem as error:
        assert error.status==429
    # Verify SDK payloads without invoking Bedrock
    import models
    with patch.dict(os.environ, CLOUDFLARE_SECRET_ARN=""), patch("cloudflare.credentials") as credentials:
        job,source,tag=start()
        worker.process(source,tag)
        check_original(job,source)
        credentials.assert_not_called()
    with patch("models.runtime") as clients, patch.dict(os.environ, STYLIST="test"):
        client=clients.return_value
        client.converse.return_value={"output":{"message":{"content":[{"text":"[]"}]}}}
        assert models.recommend([fields],prefs)==[]
        content=client.converse.call_args.kwargs["messages"][0]["content"]
        assert len(content)==1 and fields["season"] in content[0]["text"]
    with patch("app.boto3.client"):
        app.categories.put_item(Item=dict(app.key("SYSTEM","catalog"),data=dict(categories=["Custom","Hats"],styles=["Custom"])))
        assert app.catalog()==dict(categories=["Custom","Hats","Scarves","Belts","Sunglasses"],styles=["Custom"])
        values={"categories":["Tops"],"styles":["Casual"]}
        call("one","POST","/admin",values,groups="[Admins]")
        assert call("one",path="/catalog")["categories"]==["Tops"]
    target = "00000000-0000-0000-0000-000000000001"
    for item in ("a","b"):
        app.items.put_item(Item=dict(app.key(target,"item#"+item),data={"name":item},product=item))
    call(target,"POST","/history",{"ids":["a","b"],"worn":True})
    with patch("admin.boto3.client"):
        call("one","POST","/admin",{"id":target,"action":"delete"},groups="[Admins]")
    for prefix in ("item#", "look#", "wear#", "job#"):
        assert not list(app.rows(target,prefix))
    call(target,status=403)
    print("Model adapters, original-only uploads, admin catalog and budget OK")
    with patch("cloudflare.product") as product:
        for raw in (b"not an image", b"x"*3000001):
            post = call("one","POST","/uploads",upload)
            source = post["fields"]["key"]
            tag = app.s3.put_object(Bucket=app.bucket,Key=source,Body=raw)["ETag"].strip('"')
            worker.process(source,tag)
            assert state(post["id"])=="failed"
            assert not app.read("one","item#"+post["id"])
        product.assert_not_called()
    print("Invalid and oversized images rejected before generation")
