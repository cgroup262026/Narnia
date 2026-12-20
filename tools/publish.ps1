param([string]$Stack = 'narnia')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
$outputs = aws cloudformation describe-stacks --stack-name $Stack --region us-east-1 --query 'Stacks[0].Outputs' --output json
if ($LASTEXITCODE) { throw 'Stack lookup failed' }
$values = @{}
($outputs | ConvertFrom-Json) | ForEach-Object { $values[$_.OutputKey] = $_.OutputValue }
if (!$values.ClientId -or !$values.ApiUrl -or !$values.Distribution -or !$values.FrontendBucket) { throw 'Missing stack outputs' }
$config = @{clientId=$values.ClientId; api=$values.ApiUrl; region='us-east-1'} | ConvertTo-Json -Compress
Set-Content -LiteralPath frontend/config.js -Value "window.NARNIA = $config;" -Encoding utf8
aws s3 sync frontend "s3://$($values.FrontendBucket)" --region us-east-1 --exclude "config.example.js" --cache-control "max-age=60"
if ($LASTEXITCODE) { throw 'Publish failed' }
aws cloudfront create-invalidation --distribution-id $values.Distribution --paths '/*'
if ($LASTEXITCODE) { throw 'Invalidation failed' }
Write-Output $values.Url
