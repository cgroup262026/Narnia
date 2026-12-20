# NARNIA

[מדריך בעברית לפריסה, בדיקות וחישוב העלויות](tools/docs/DEPLOYMENT-HE.md)

The static HTML/CSS and vanilla JS screens in `frontend/` use a Cognito public client and an authenticated HTTP API. [Screen and API reference](tools/docs/API.md) covers data, errors and access. The SAM stack creates a new application pool and Admins group, five on-demand DynamoDB tables, two private S3 buckets, CloudFront with OAC, API Gateway, eight Python 3.12 Lambdas with separate execution roles and seven-day CloudWatch logs. No team IAM users, groups or access changes.

## Project layout

Run commands from the repository root. The website lives in `frontend/`, Lambda code in `backend/`, and SAM reads `template.yaml`.

| Path | Purpose |
| --- | --- |
| [tools/tests](tools/tests/) | Local checks, mock AWS services and policy tests |
| [tools/preview](tools/preview/) | Demo with sample data. Run `node tools/preview/server.cjs` and open http://127.0.0.1:4173/ |
| [tools/docs](tools/docs/) | API reference and Hebrew deployment guide |
| [tools/infra](tools/infra/) | IAM policy templates and policy preparation script |
| [tools/publish.ps1](tools/publish.ps1) | Publish the frontend to AWS |

## Deployment decision

**Uploads work without Cloudflare.** With no secret, the worker saves a metadata-free copy of the original photo (up to 1600 pixels on its longest side). The same fallback applies to exhausted limits, network failures, invalid credentials and unusable model output. A content rejection such as Cloudflare 3030 instead asks for another photo and saves no garment. Files must still pass validation. All five fields come from the user.

- `StyleModel` defaults to `amazon.nova-lite-v1:0` for outfit recommendations through Bedrock Converse in us-east-1. [AWS model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html).
- [Cloudflare Workers AI FLUX.2 Klein 4B](https://developers.cloudflare.com/changelog/post/2026-01-15-flux-2-klein-4b-workers-ai/) handles product photos only when configured. Confirm external processing is permitted and inform users before enabling it. An image copy leaves AWS. Cloudflare is independent of the AWS region and credits.

## Before deploying the split backend

Use a fresh SAM build and change set. Discard any pending two-function change set. For an existing installation with a Records table, stop before deploying and plan a data migration. This template assumes a first installation. Update the five IAM documents listed in [the deployment guide](tools/docs/DEPLOYMENT-HE.md) before deploying. The browser and API changes must be released together. The nine seven-day log groups cover the gateway and eight functions. There are no CloudWatch alarms.

## Prepare

Use an authorized deployer in the shared account. Existing access for Roei, Or and Gefen is unchanged. Verify account and region with AWS CLI v2. Use SAM CLI, Docker for Linux Lambda dependencies, and PowerShell from this repo. The supplied IAM policies assume stack name narnia and region us-east-1. Keep stack name and region stable.

The deployer needs CloudFormation stack/change-set and SAM artifact bucket operations, or a CloudFormation service role with the resource permissions plus permission to pass it. Provisioning requires create/read/update/delete/tag access for Lambda and invocation permissions/config, HTTP API and stage, Cognito pools/clients/groups, DynamoDB including TTL, S3 buckets/policies/notifications/CORS/lifecycle, CloudFront distribution/OAC and log groups/retention. Allow creation, inline and managed policy attachment, passing to Lambda and cleanup of stack execution roles. Use IAM capability acknowledgment. Publishing needs DescribeStacks, ListBucket/PutObject for the site and CreateInvalidation. Application admin assignment requires Cognito AdminAddUserToGroup separately. Operators need log read and Bedrock model/profile discovery for diagnostics. Model invocation is through the Lambda roles. Team IAM permissions do not confer app administration.

Use the project deployment profile. Replace ACCOUNT_ID in both tools/infra policy templates before attaching them to the deployer. They cover stack change sets and artifact storage only. For a new, unused bucket name run the create command once. Skip it on subsequent deployments. Stop on errors and keep the same PowerShell session.

Attach [NarniaDeployAndPublish](tools/infra/NarniaDeployAndPublish.json) directly to the deployer after replacing ACCOUNT_ID. This allows passing NarniaDeploymentRole to CloudFormation, uploading site files and invalidating the tagged distribution. Keep the same PowerShell session for subsequent commands.

~~~powershell
$env:AWS_PROFILE = 'narnia'
$accountId = aws sts get-caller-identity --query Account --output text --region us-east-1
if ($LASTEXITCODE -ne 0 -or $accountId -notmatch '^[0-9]{12}$') { throw 'Check the AWS profile' }
$deploymentRole = "arn:aws:iam::${accountId}:role/NarniaDeploymentRole"
$deployBucket = "narnia-deploy-$accountId-us-east-1"
$deployBucket
aws s3api create-bucket --bucket $deployBucket --region us-east-1
~~~

If you already created narnia/cloudflare, use the Cloudflare deployment command below instead of the first sam deploy command. Publish only after a successful deployment. RemoteSigned applies only to the child PowerShell process.

~~~powershell
aws sts get-caller-identity
sam validate --lint --region us-east-1
sam build --use-container
sam deploy --stack-name narnia --region us-east-1 --s3-bucket $deployBucket --s3-prefix narnia --role-arn $deploymentRole --capabilities CAPABILITY_IAM --confirm-changeset
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\tools\publish.ps1
~~~

The team shares [frontend/config.js](frontend/config.js) through Git. The publish script refreshes the public region, API URL and Cognito client ID from stack outputs, syncs static files without deleting remote objects, and invalidates CloudFront. Repeat after changes and wait for invalidation. Use the printed HTTPS URL. Only its origin is allowed by API and photo CORS. Never publish AWS keys, client secrets or developer files in frontend/. Use only the site bucket for public content.

Register a user and verify by email. In the new pool, an authorized operator can promote the intended app admin using the actual Cognito username and PoolId output. Sign in again after membership changes, then open /pages/admin.html.

~~~powershell
aws cognito-idp admin-add-user-to-group --region us-east-1 --user-pool-id <PoolId> --username <CognitoUsername> --group-name Admins
~~~

## Enable Cloudflare for the worker

Use Workers Free for the test account. Create a [Workers AI token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) scoped to this account with Workers AI Read and Edit. An authorized operator creates an **Other type of secret** in AWS Secrets Manager in us-east-1 using the default Secrets Manager encryption key. Use two case-sensitive key/value fields, `accountId` (32 hex characters) and `apiToken` (token without Bearer). Use a dedicated secret such as `narnia/cloudflare`. Only its complete ARN goes into SAM. Never put the token in source, the frontend, command history or chat. Only the worker gets GetSecretValue on that ARN. Rotation takes effect on the next job.

After sam build, deploy with this command and run tools/publish.ps1. Preserve the ARN on later updates. Omitting configuration on a fresh stack runs original-only. Check the actual parameter value on updates.

~~~powershell
$secretArn = (Read-Host 'Cloudflare secret ARN in us-east-1').Trim()
if ($secretArn -cnotmatch "^arn:aws:secretsmanager:us-east-1:${accountId}:secret:narnia/cloudflare-[a-zA-Z0-9]{6}$") { throw 'Check the secret ARN, account and region before continuing' }
sam deploy --stack-name narnia --region us-east-1 --s3-bucket $deployBucket --s3-prefix narnia --role-arn $deploymentRole --capabilities CAPABILITY_IAM --confirm-changeset --parameter-overrides "CloudflareSecretArn=$secretArn" "StyleModel=amazon.nova-lite-v1:0"
~~~

## Check in order

1. Open CloudFront, register, confirm, sign in. Check GET /wardrobe returns an empty items array, Home offers the first upload, My Closet is empty and a request without a token gets 401. Verify reset and logout. Register a second account in a separate session.
2. Enter name, category, color, style and one or more seasons manually. No model detects garments or fills in fields. With the image model enabled, select or capture a clear JPEG/PNG of one item, approve and save. Check POST /uploads, private multipart S3 POST, job progression and the new card. Check GET /jobs/{id} for ready with imageMode=generated and compare the generated image against original pattern, color and cut. Generation can change details. Test validation with an unreadable file and inspect worker logs. Confirm duplicate events leave one item. Use a separate test stack or local mocks for forced failures.
3. Add distinct items for both users. Confirm separate lists and 404 on foreign edit/delete/job. Test edits, hearts, category filter, building and saving a look, today's wear toggle, history/date and statistics. Generate with weather and occasion, page through results, save and replace a piece. Verify the anchor from Statistics. Test ordinary admin denial and block/unblock with a disposable account. Deletion removes related history. Test account deletion only with disposable data.
4. Find API status and request ID in the AccessLogs output log group. Match gateway ID to the route handler logs under /aws/lambda/<physical function name>. Match upload ID to ImageWorkerFunction logs. Check Lambda errors/timeouts, S3 notification prefix, model permissions, provider availability and throttling. Logs omit tokens, bodies, images and signed URLs. Avoid enabling raw request logging.

## Budget

**$100 total for the project.** Track cumulative gross usage across stacks, tests and months before promotional credits. Set billing alerts separately and check actual spend frequently. Alerts and application counters do not stop all AWS charges.

First month planning example with 50 users, ten uploads each, one garment and one output each, and one recommendation request per user. Assume no other traffic and one month of generated image retention for the estimate. [Cloudflare Workers Free](https://developers.cloudflare.com/workers-ai/platform/pricing/) has 10,000 neurons per UTC day shared with other traffic. The worker reserves at most 80 attempts per UTC day and 500 over the table lifetime. Spread 500 generations over at least seven UTC days. Counters track attempts, not actual neuron consumption. Confirm the plan and check the dashboard. [AWS Nova example rates](https://aws.amazon.com/blogs/machine-learning/prompting-for-the-best-price-performance/) are approximately $0.06 input and $0.24 output per million tokens. Verify actual region, model, provider pricing and taxes at deployment.

| Work | Assumed volume | Estimate |
| --- | --- | ---: |
| Reference image generation | 500 within Workers Free allocation | $0 |
| Recommendation | 50 × 2,000 input and 500 output tokens | $0.012 |
| Model subtotal | Before retries or tests | $0.012 |

Allow an illustrative $10 first-month reserve for other services, giving roughly $10.01 planned. This is a contingency assumption, not a quote. Recalculate with actual tokens, traffic and days of retention. Include the separately managed Secrets Manager secret and reads, Lambda duration and invocations, HTTP requests and polling, Cognito active users/email limits and possible SES, DynamoDB reads/writes/storage, S3 including artifacts, requests and transfer, CloudFront traffic and invalidations, CloudWatch logs and any paid monitoring. Original photos expire after seven days. Generated and fallback objects, records and build artifacts persist until removed. Project duration is unknown. A different model requires a new estimate before enabling it.

A conditional reservation in SYSTEM limits the table lifetime to 500 Cloudflare attempts and 50 recommendation attempts, including tests, failed inferences and regeneration. No automatic monthly reset. These are shared caps, not per-person entitlements. Public registration can consume them. Failed or abandoned uploads and other traffic can still incur service charges. Limit distribution to the project audience. For teardown, export needed data with authorization, empty only the stack's two buckets, run `sam delete --stack-name narnia --region us-east-1` and review the separately managed secret, Cloudflare token, residual build artifacts and billing. This destroys user accounts and records.

## Local verification

~~~powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements.txt moto boto3 cfn-lint
.venv/Scripts/python tools/tests/check.py
.venv/Scripts/cfn-lint -t template.yaml -r us-east-1
npm install --no-save --package-lock=false jsdom playwright-core
node tools/tests/check-ui.cjs
node --test tools/tests/check-auth.cjs
node --test tools/tests/prepare-policies.test.cjs
.venv/Scripts/python tools/tests/check-integration.py
# Optional browser test with Microsoft Edge installed
.venv/Scripts/python tools/tests/check-integration.py --browser
~~~

Use Python 3.12 with PyYAML and Node 24. tools/tests/local_sam.py loads the handler mapping and table definitions from template.yaml. Moto emulates S3 and DynamoDB. JWT claims, Cloudflare HTTP and Bedrock responses are synthetic. jsdom runs all pages against mocked fetch and checks error display. The authentication tests cover interrupted registration, reopening email verification, resend, invalid codes and existing accounts. These tests do not prove live Cognito, IAM, model access, real browser layout, S3 CORS or deployment. The supplied materials contained the implementation brief and repository. The proposal, diagrams, lecturer instructions, external designs, starter ZIP and Section 05 IDs were unavailable. Add the actual Section 05 references to each matching handler, model/worker flow and page script using the mapping in tools/docs/API.md when provided.
