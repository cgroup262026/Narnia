# NARNIA | מדריך פריסה ובדיקות ב־AWS

**יעד הפריסה הראשונה הוא להירשם, להתחבר ולראות ארון ריק דרך כתובת HTTPS.** גם אם CloudFormation מסיים בהצלחה, צריך לפרסם את קובצי האתר בנפרד. אפשר להוסיף בגד גם ללא Cloudflare. במקרה זה נשמר עותק של הצילום המקורי.

## מה כבר נמצא במאגר

| רכיב | תפקיד |
| --- | --- |
| [frontend](../../frontend/) | 12 מסכים, כולל כניסה, הרשמה, שחזור סיסמה, ארון, מועדפים, היסטוריה, סטטיסטיקה וניהול |
| [app.py](../../backend/app.py) | API ב־Python שבודק זהות, בעלות על פריטים והרשאות מנהל, שומר נתונים ומבקש המלצות |
| [worker.py](../../backend/worker.py) ו־[models.py](../../backend/models.py) | בדיקת תקינות הקובץ ועיבוד ברקע, יצירת תמונת מוצר דרך [Cloudflare](../../backend/cloudflare.py) והמלצת לבוש דרך Bedrock |
| [template.yaml](../../template.yaml) | הגדרת המשאבים ש־AWS SAM ו־CloudFormation מקימים בחשבון |
| [publish.ps1](../publish.ps1) | קריאת פלט הפריסה, יצירת קובץ ההגדרות של האתר, פרסום ל־S3 ורענון CloudFront |
| [API.md](API.md) | מיפוי המסכים לנתונים, נקודות הקצה, השגיאות וההרשאות |

### לפני פריסת הגרסה המפוצלת

אם אישור הפריסה הקודמת של שתי הפונקציות עדיין ממתין, בחרו `N`. אם כבר נפרסה טבלת `Records`, עצרו לפני עדכון המחסנית. התבנית מיועדת לפריסה ראשונה ואין בה העברת נתונים מהטבלה הישנה.

### תיקון הרשאות לפני ניסיון חוזר

הריצו משורש הפרויקט `node tools/infra/prepare-policies.cjs` עם פרופיל `narnia` מוגדר. הסקריפט קורא את זהות החשבון ומצב המחסנית ומייצר שלושה קובצי JSON בתיקיית `.deployment-policies`. הוא אינו משנה את AWS. ודאו שהפקודה הצליחה ושמספר החשבון נכון. בהיעדר מחסנית הפלט הוא `NO_STACK` והקבצים אינם כוללים הרשאות ניקוי למזהים ישנים. כאשר המחסנית קיימת, ודאו שמזהי ה־API וה־OAC בקבצים תואמים למשאבי המחסנית. אם הסקריפט נכשל, עצרו. אין להשתמש בגיבויי `.previous` או בקובצי `.tmp`.

בעל הרשאות IAM יבצע את הפעולות לפי הסדר על `NarniaDeploymentRole` בלבד.

1. צרו או עדכנו מדיניות עצמאית מסוג Customer managed בשם `NarniaApiDeployment` ושייכו אותה לתפקיד. הסעיף `CreateTaggedStageWithProjectLogs` מאפשר `apigateway:*` בנתיב אוסף השלבים `/apis/*/stages` באזור us-east-1 רק כשבקשת הפעולה כוללת גם תג `Project=narnia` וגם יעד לוגים של הפרויקט בחשבון. ההגבלה חלה על בקשות תואמות בכל API באזור. יש לוודא ש־IAM מקבל את המדיניות וששני התנאים זמינים גם בבדיקת התיוג בזמן הפריסה. אם אחד מהם חסר, הסעיף לא יתיר את הפעולה.
2. רק אחרי השיוך החליפו את תוכן המדיניות המוטמעת `NarniaComputeDeployment`. הרשאות ה־API עברו למדיניות העצמאית.
3. עדכנו את המדיניות המוטמעת `NarniaCloudFrontDeployment` מהקובץ שנוצר. ודאו שקיים בו `ManageCurrentOAC` אם המשאב קיים במחסנית.

במצב `ROLLBACK_FAILED` עצרו לפני פריסה. מחיקת המחסנית עלולה למחוק טבלאות, משתמשים וקבצים. בדקו את המשאבים שנותרו וגבו מידע נחוץ. רק לאחר אישור מחיקה מפורש, בעל הרשאת `cloudformation:DeleteStack` יוכל למחוק את המחסנית דרך CloudFormation ולהמתין ל־`DELETE_COMPLETE`. אין להמשיך אם המחיקה נכשלה.

לאחר החלפת המחסנית או המשאבים הריצו את הסקריפט שוב ועדכנו את שתי המדיניות של API ו־CloudFront כדי להחליף את המזהים הישנים. אם נדרש ניקוי לפני סיום פריסה חדשה יש לרענן את הקבצים תחילה. בדקו את מגבלות הגודל מול המדיניות המחוברת בפועל. החישוב המקומי מניח חמש מדיניות מוטמעות.

### יתר הרשאות הפריסה

יש לעדכן את שאר המדיניות לפי קובצי `tools/infra` לאחר החלפת `ACCOUNT_ID` במספר החשבון.

- תחת IAM → Policies עדכנו את `NarniaLambdaBoundary` ואת `NarniaIamDeployment` ושמרו כגרסה פעילה.
- תחת IAM → Roles → NarniaDeploymentRole ודאו שגם המדיניות המוטמעות `NarniaStorageDeployment`, `NarniaCognitoDeployment` ו־`NarniaLogsDeployment` מעודכנות.
- השתמשו בדלי הפריסה שכבר נוצר ובצעו בנייה חדשה. בתוכנית השינוי לפריסה ראשונה חפשו שמונה פונקציות, שמונה תפקידי הרצה, חמש טבלאות ותשע קבוצות לוגים. אין התראות CloudWatch. פרסמו את קובצי האתר המעודכנים רק אחרי הצלחת המחסנית.

האתר מוגש דרך CloudFront מתוך דלי S3 פרטי. Cognito מאמת משתמשים. API Gateway בודק את האסימון ומעביר בקשות ל־Lambda. הנתונים ב־DynamoDB מחולקים לפי מזהה המשתמש המאומת. התמונות נשמרות בדלי S3 פרטי נפרד. אחרי העלאה ישירה לדלי, Lambda נוספת מעבדת את התמונה והאתר בודק את מצב המשימה.

הבדיקות המקומיות השתמשו ב־Moto, בתשובות מודלים מדומות וב־jsdom. נבדקו בין היתר ארון ריק, בידוד משתמשים, אירוע כפול, אימות פרטי בגד, כשל במודל וטעינת המסכים. התבנית עברה cfn-lint. לא בוצעה פריסה בחשבון, בדיקת דפדפן מול AWS או בדיקת איכות של תמונה אמיתית.

## 1. הכנת המחשב והחשבון

מספיק שחבר צוות אחד עם הרשאות פריסה יריץ את התהליך. השתמשו בחשבון הפיתוח המשותף ובאזור `us-east-1`. גישת IAM קיימת כשלעצמה אינה מבטיחה הרשאות פריסה. ראו [הרשאות נדרשות](../../README.md#prepare). אין צורך ליצור משתמשי IAM חדשים.

1. התקינו [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) ו־[Docker Desktop ל־Windows](https://docs.docker.com/desktop/setup/install/windows-install/). הפעילו את Docker במצב Linux containers.
2. פתחו ב־VS Code את תיקיית Narnia, בחרו Terminal → New Terminal ופתחו PowerShell. לאחר התקנת הכלים כדאי לפתוח חלון חדש.
3. מתוך תיקיית הפרויקט הריצו את הבדיקות הבאות.

~~~powershell
Set-Location -LiteralPath (git rev-parse --show-toplevel)
Test-Path .\template.yaml
aws --version
sam --version
docker version
aws configure list-profiles
~~~

נדרש לקבל True ובדיקת Docker צריכה להציג גם Server. בחרו פרופיל מאושר מתוך הרשימה. אם אין פרופיל, הגדירו את הגישה לפי [שיטת ההתחברות של הצוות](https://docs.aws.amazon.com/cli/latest/userguide/cli-chap-authentication.html). אל תשמרו מפתחות במאגר.

~~~powershell
$env:AWS_PROFILE = Read-Host 'AWS profile name'
$env:AWS_DEFAULT_REGION = 'us-east-1'
aws sts get-caller-identity
~~~

בפרופיל SSO שמצריך כניסה הריצו `aws sso login --profile $env:AWS_PROFILE` ונסו שוב. ודאו ש־Account הוא חשבון הפרויקט וש־Arn הוא זהות הפריסה שנבחרה. השאירו את אותו חלון פתוח להמשך. לפני פריסה הגדירו ב־Billing התראות לצריכה המצטברת של הפרויקט, למשל ב־$50, $75 ו־$90. התראה חודשית לבדה אינה מודדת את התקציב הכולל.

## 2. בנייה ופריסה

אם יצירת תוכנית השינויים נכשלת עם `CreateChangeSet` על `transform/Serverless-2016-10-31` והזהות בשגיאה היא `assumed-role/NarniaDeploymentRole/AWSCloudFormation`, ודאו שהגרסה הפעילה של `NarniaIamDeployment` המשויכת לתפקיד כוללת את `UseSamTransform`. אחרי עדכון המדיניות הריצו שוב את פקודת הפריסה עם אותם פרמטרים. אין צורך ליצור מחדש את הדלי.

אם התפקיד AWSServiceRoleForAPIGateway עדיין חסר, ודאו שהגרסה הפעילה של המדיניות העצמאית NarniaIamDeployment כוללת את CreateApiGatewayServiceLinkedRole. ההרשאה מאפשרת ל־API Gateway ליצור את תפקיד השירות בעת הפריסה. לעדכון מדיניות קיימת בחרו IAM → Policies → NarniaIamDeployment → Edit → JSON והשתמשו בקובץ המעודכן עם מספר החשבון. שמרו כגרסת ברירת המחדל.

לפני הפריסה צרו ב־IAM מדיניות עצמאית בשם `NarniaLambdaBoundary` מתוך [קובץ הגבול](../infra/NarniaLambdaBoundary.json), אחרי החלפת `ACCOUNT_ID` במספר החשבון. SAM מחיל אותה כגבול על שמונת תפקידי Lambda. אל תגדירו את הגבול על תפקיד הפריסה עצמו. הגבול מותאם לשם המחסנית `narnia`, לסוד `narnia/cloudflare` ולמודל `amazon.nova-lite-v1:0`.

כדי להימנע ממגבלת הגודל המצטברת של מדיניות מוטמעת, צרו את `NarniaIamDeployment` כמדיניות עצמאית (Customer managed) דרך IAM → Policies → Create policy → JSON. השתמשו ב[קובץ הרשאות הפריסה](../infra/NarniaIamDeployment.json) אחרי אותה החלפה. תחת IAM → Roles → NarniaDeploymentRole → Add permissions → Attach policies בחרו רק ב־`NarniaIamDeployment`. אם ניסיון ליצור אותה כ־Inline נכשל, השאירו את חמש המדיניות הקיימות במקומן.

מריצים את הפקודות הבאות אחת בכל פעם משורש המאגר. עוצרים אם פקודה נכשלת. SAM קורא את ה־YAML, בונה את קוד Python עם הספרייה Pillow עבור Linux ואורז את הקבצים. העלאה של קובץ ה־YAML לבדו לקונסולה לא תכלול את קוד ה־Lambda בתיקיית backend.

בחרו את פרופיל הפריסה ב־PowerShell. החליפו את ACCOUNT_ID בשתי תבניות ההרשאות שבתיקיית tools/infra במספר החשבון לפני השיוך למשתמש הפורס בלבד. ההרשאות מכסות את תוכניות השינוי ואת אחסון קובצי הפריסה. הקמת המשאבים ופרסום האתר דורשים הרשאות נוספות. ודאו שמספר החשבון נכון. הריצו את פקודת יצירת הדלי פעם אחת בלבד, אחרי שווידאתם שהשם חדש. אם הדלי כבר קיים בחשבון דלגו על פקודת היצירה. עצרו במקרה של שגיאה והמשיכו באותו חלון PowerShell גם בסעיף 5.

אחרי החלפת ACCOUNT_ID במספר החשבון, הוסיפו את [NarniaDeployAndPublish](../infra/NarniaDeployAndPublish.json) ישירות למשתמש הפורס roei בלבד. ההרשאה מאפשרת להעביר את התפקיד ל־CloudFormation, לפרסם קבצים בדליים בחשבון ששמם מתחיל ב־narnia-static- ולרענן את המטמון של הפצת הפרויקט. שמרו את חלון PowerShell פתוח להמשך.

~~~powershell
$env:AWS_PROFILE = 'narnia'
$accountId = aws sts get-caller-identity --query Account --output text --region us-east-1
if ($LASTEXITCODE -ne 0 -or $accountId -notmatch '^[0-9]{12}$') { throw 'Check the AWS profile' }
$deploymentRole = "arn:aws:iam::${accountId}:role/NarniaDeploymentRole"
$deployBucket = "narnia-deploy-$accountId-us-east-1"
$deployBucket
aws s3api create-bucket --bucket $deployBucket --region us-east-1
~~~

אם כבר יצרתם את הסוד narnia/cloudflare, אחרי הבנייה דלגו על פקודת sam deploy שבסעיף זה ועברו ישירות לפקודות בסעיף 5 עם ה־ARN. פרסמו רק אחרי שהפריסה הצליחה. RemoteSigned חל רק על תהליך PowerShell שמפעיל את סקריפט הפרסום.

~~~powershell
sam validate --lint --region us-east-1
sam build --use-container
sam deploy --stack-name narnia --region us-east-1 --s3-bucket $deployBucket --s3-prefix narnia --role-arn $deploymentRole --capabilities CAPABILITY_IAM --confirm-changeset
~~~

בשלב האישור בדקו את רשימת השינויים. צפויים תפקידי הרצה ל־Lambda. אם מוצעת מחיקה או החלפה של מידע קיים שלא תכננתם, עצרו ובדקו. קובצי הפריסה נשמרים תחת narnia/ בדלי הייעודי. [מדריך הבנייה של SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-build.html) ו[מדריך הפריסה](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html).

בקונסולת AWS בחרו N. Virginia → CloudFormation → Stacks → narnia. המתינו ל־CREATE_COMPLETE או UPDATE_COMPLETE. בלשונית Outputs נמצאים בין השאר Url לאתר, ApiUrl לשרת, PoolId למאגר המשתמשים ו־AccessLogs ליומן הבקשות. אם הפריסה נכשלת, בדקו ב־Events את המשאב הראשון עם CREATE_FAILED או UPDATE_FAILED ואת סיבת הכשל.

## 3. פרסום האתר

ודאו שתיקיית frontend מכילה רק תוכן שמותר לפרסם. הקובץ `frontend/config.js` משותף לצוות דרך Git. הסקריפט מעדכן את הגדרות החיבור הציבוריות בקובץ ומסנכרן את התיקייה כולה.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tools\publish.ps1
~~~

הסקריפט יוצר את `frontend/config.js` מהפלט של אותו Stack. הוא מעלה את האתר ומבקש ניקוי מטמון. פתחו את כתובת CloudFront שמודפסת בסוף לאחר השלמת ה־Invalidation. פתיחה מקומית של index.html לא תעבוד מול הגדרות CORS של הפריסה.

## 4. בדיקת הפריסה הבסיסית

- בדף ההרשמה נסו `asdasd`: צריכה להופיע רשימת הדרישות החסרות מתחת לסיסמאות, בלי בקשת SignUp ובלי מעבר לדף האימות. הדרישות הן 8–256 תווים, אות אנגלית גדולה וקטנה, ספרה וסימן מיוחד, ללא רווחים, והתאמה לאישור הסיסמה. תבנית ה־Stack מגדירה במפורש את דרישות האורך המינימלי וארבעת סוגי התווים גם ב־Cognito; השינוי בשרת מחייב פריסת תשתית.
- הירשמו עם כתובת דוא״ל נגישה, הזינו את הקוד, התחברו ופתחו My Closet. מצופה ארון ריק. ב־F12 → Network חפשו wardrobe עם סטטוס 200 ועם items ו־looks ריקים.
- בדקו התנתקות, התחברות מחדש ושחזור סיסמה. נסו משתמש שני בחלון פרטי. [מכסת הדוא״ל המובנית של Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/quotas.html) היא 50 הודעות ביום לחשבון. גם שליחה חוזרת ואיפוס צורכים הודעות. פצלו הרשמה של 50 נבדקים לימים שונים או הגדירו SES מראש ובדקו עלויות.
- ודאו שבקשה בלי אסימון מוחזרת עם 401. הפקודות הבאות אינן שולחות פרטי התחברות.

~~~powershell
$api = aws cloudformation describe-stacks --stack-name narnia --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue | [0]" --output text
curl.exe -i "$api/wardrobe"
~~~

- לניהול, לאחר הרשמה, מפעיל מורשה יכול להוסיף את המשתמש לקבוצת Admins ב־Cognito בתוך ה־Pool שזוהה ב־Outputs. התנתקו והתחברו מחדש ואז פתחו את הנתיב `/pages/admin.html` באתר. משתמש רגיל אמור לקבל 403 מה־API. מנהל אפליקציה אינו מקבל הרשאות AWS.

## 5. הפעלת התמונות וההמלצות

1. ב־Cloudflare ודאו שהחשבון במסלול Workers Free. השתמשו ב־Account ID וב־[API Token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) עם הרשאות Workers AI Read ו־Edit לחשבון הזה. בדקו שמותר להעביר צילום לעיבוד חיצוני ועדכנו את המשתמשים. התשתית של AWS נשארת ב־us-east-1.
2. ב־AWS Secrets Manager באזור us-east-1 בחרו Store a new secret ואז Other type of secret. הגדירו שני שדות בדיוק בשם `accountId` ו־`apiToken`. הזינו את הטוקן ללא המילה Bearer. השתמשו במפתח ההצפנה המובנה של Secrets Manager ובשם ייעודי כגון `narnia/cloudflare`. העתיקו רק את ה־ARN המלא של הסוד. אין להכניס את הטוקן לקוד, לפקודה או לצ׳אט. רק ה־Worker מקבל הרשאת קריאה לסוד.
3. לאחר בנייה הריצו את הפקודות הבאות. שמרו על אותו ARN בעדכונים עתידיים. בפריסה חדשה ללא ARN התמונות יישמרו ללא יצירת תמונת מוצר.

~~~powershell
$secretArn = (Read-Host 'Cloudflare secret ARN in us-east-1').Trim()
if ($secretArn -cnotmatch "^arn:aws:secretsmanager:us-east-1:${accountId}:secret:narnia/cloudflare-[a-zA-Z0-9]{6}$") { throw 'Check the secret ARN, account and region before continuing' }
sam deploy --stack-name narnia --region us-east-1 --s3-bucket $deployBucket --s3-prefix narnia --role-arn $deploymentRole --capabilities CAPABILITY_IAM --confirm-changeset --parameter-overrides "CloudflareSecretArn=$secretArn" "StyleModel=amazon.nova-lite-v1:0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tools\publish.ps1
~~~

4. הזינו שם, קטגוריה, צבע, סגנון ועונה אחת לפחות. כל הפרטים מוזנים ידנית. המערכת בודקת את תקינות הקובץ ואינה מזהה אם הוא מכיל בגד. התחילו בתמונה אחת של בגד יחיד, JPEG או PNG עד 3 מיליון בתים ועד 20 מגה־פיקסל. אשרו את התצוגה ושמרו. בדקו בתשובת GET /jobs/{id} מעבר ל־ready עם imageMode=generated והתאמה לצבע, לדוגמה ולגזרה. אל תשלחו שוב מיד אם יש עיכוב. בדקו את מזהה המשימה ב־CloudWatch.
5. הוסיפו פריט שני ובקשו המלצה אחת. בדקו שהפריטים קיימים בארון ושמירת לוק, מועדפים, סימון לבישה, היסטוריה וסטטיסטיקה נשמרים גם אחרי רענון. ודאו שמשתמש שני לא רואה את הפריטים. בדיקות חיות צורכות תקציב ומכסה.

אם השירות אינו זמין, הסוד שגוי או המכסה נגמרה, תקבלו ready עם imageMode=original. הארון יציג הודעה ויישמר עותק ללא מטא־דאטה, עד 1,600 פיקסלים בצלע הארוכה. העותק נשמר בנפרד מ־source/ ולכן לא יימחק אחרי שבעה ימים. אם השירות מסמן תוכן (למשל שגיאה 3030), תקבלו rejected והטופס יבקש צילום אחר בלי לאבד את הפרטים. אין יצירת פריט במקרה כזה. קובץ פגום או כשל באחסון עלולים להחזיר failed.

## 6. אומדן לחודש הראשון

50 משתמשים, עד 10 העלאות לאדם ובקשת המלצה אחת לאדם. במסלול [Workers Free](https://developers.cloudflare.com/workers-ai/platform/pricing/) המכסה המשותפת היא 10,000 Neurons ביום. הקוד מגביל ל־80 ניסיונות ביממת UTC ול־500 לאורך חיי הטבלה. כדי לייצר 500 תמונות צריך לפחות שבע יממות מכסה. המונים סופרים ניסיונות ולא מודדים את השימוש בפועל. בדקו את לוח הבקרה, במיוחד אם החשבון משותף.

לפי [דוגמת התמחור של AWS ל־Nova Lite](https://aws.amazon.com/blogs/machine-learning/prompting-for-the-best-price-performance/) השתמשנו ב־$0.06 למיליון טוקני קלט ו־$0.24 למיליון טוקני פלט.

| פעולה | חישוב בדולרים | תוצאה |
| --- | --- | ---: |
| 500 תמונות מוצר | במסגרת המכסה החינמית | $0 |
| 50 המלצות | `50 × (2000 × 0.06 + 500 × 0.24) / 1,000,000` | $0.012 |
| סך המודלים | | $0.012 |
| רזרבה משוערת לשאר השירותים | | $10.000 |
| סכום תכנון מעוגל | | **$10.01** |

הרזרבה היא בחירה לצורכי תכנון. לא בוצעה מדידת חשבון בפועל. נכללים בה באופן משוער אחסון הסוד וקריאות אליו, אחסון תמונות ותעבורה, בקשות API ובדיקות סטטוס, זמן Lambda, מסד נתונים, אימות, דוא״ל ולוגים. המקור מיועד לפקיעה אחרי שבעה ימים. עלות תמונות המוצר חושבה לתקופה של חודש בהנחת הרזרבה, אבל אין מחיקה אוטומטית שלהן בתום החודש. גם נתונים וקובצי פריסה עלולים להמשיך לצבור עלות. יש לבדוק מסים ומחיר עדכני לפני הפעלה.

התקציב הוא **$100 לכל הפרויקט**. עקבו אחר ההוצאה המצטברת לפני קיזוז קרדיטים. המונים משותפים לכל המשתמשים לאורך חיי הטבלה ומגבילים ל־500 ניסיונות יצירה ו־50 ניסיונות המלצה. קריאות בדיקה, בקשה חוזרת וכשל לאחר שמירת מקום במכסה נספרים. יצירת Stack נוסף יוצרת טבלה ומונים חדשים. המונים לא מגבילים חיובי AWS אחרים.

## 7. תחזוקה ואבחון

| תסמין | בדיקה ראשונה |
| --- | --- |
| פקודה לא מוכרת | בדקו התקנה ופתחו חלון PowerShell חדש |
| Docker אינו זמין | הפעילו Docker Desktop ובדקו docker version |
| AccessDenied בפריסה | ודאו חשבון ופרופיל ובדקו איזו פעולה חסרה ב־CloudFormation Events |
| 403 בפתיחת האתר | בדקו שהפרסום הסתיים ושפתחתם את כתובת CloudFront |
| Missing site configuration | בדקו ש־config.js נטען ב־Network וש־publish.ps1 הצליח |
| שגיאת API | בדקו ב־CloudWatch את AccessLogs ואת יומן הפונקציה המתאימה לנתיב לפי [מפת הנתיבים](API.md) לפי מזהה בקשה |
| משימת תמונה failed | חפשו את מזהה המשימה ביומן ImageWorkerFunction ובדקו פורמט, הרשאות כתיבה ומצב המשימה. עבור fallback=original בדקו גם סוד ומכסת Cloudflare |

אם קוד אימות לא הגיע, ודאו שאתם באתר CloudFront ולא בדמו המקומי, שאינו שולח דוא״ל. בדקו את כתובת הנמען, תיקיית הספאם ותשובת SignUp או ResendConfirmationCode ב־Network. מעבר לדף האימות מצריך תשובה עם CodeDeliveryDetails בערוץ EMAIL; זו אינה הוכחה להגעת ההודעה לתיבה. שגיאת CodeDeliveryFailureException, שגיאת הרשאות שליחה או LimitExceededException דורשות בדיקת הגדרות הדוא״ל והמכסה. אל תשלחו קודים שוב ושוב בזמן הבדיקה.

הפקודות הבאות קוראות בלבד את מדיניות הסיסמאות והגדרות השליחה מה־Stack הקיים, עם פרופיל AWS מורשה. הן אינן משנות משתמשים או שולחות מייל:

~~~powershell
$authPoolId = aws cloudformation describe-stacks --stack-name narnia --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='PoolId'].OutputValue | [0]" --output text
if ($LASTEXITCODE -ne 0 -or !$authPoolId -or $authPoolId -eq 'None') { throw 'Check the AWS profile and stack outputs' }
aws cognito-idp describe-user-pool --region us-east-1 --user-pool-id $authPoolId --query 'UserPool.{PasswordPolicy:Policies.PasswordPolicy,AutoVerified:AutoVerifiedAttributes,Email:EmailConfiguration,EmailConfigurationFailure:EmailConfigurationFailure,Verification:VerificationMessageTemplate}' --output json
~~~

לשינוי עיצוב בלבד הריצו שוב את סקריפט הפרסום. לשינוי Backend או YAML הריצו validate, build ו־deploy עם הפרמטרים הרצויים. אם השתנו כתובות או מזהי Cognito, פרסמו גם את האתר מחדש. שמרו על שם ה־Stack ועל האזור. בסיום הפרויקט תכננו גיבוי וכיבוי מסודר עם הצוות לפי [הוראות התחזוקה](../../README.md#budget). מחיקת ה־Stack עלולה למחוק משתמשים ונתונים.
