// Read CloudFormation only. Never writes to IAM or changes the stack.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

function prepare(account, events, stackId = events[0]?.StackId) {
  assert.match(account, /^\d{12}$/)
  if (events.length) {
    assert.ok(stackId.startsWith('arn:aws:cloudformation:us-east-1:' + account + ':stack/narnia/'))
    for (const event of events) assert.equal(event.StackId, stackId, 'Unexpected stack ID')
  }
  const policies = {}
  for (const name of ['Api', 'CloudFront', 'Compute', 'Cognito', 'Logs', 'Storage', 'Iam']) {
    const source = fs.readFileSync(path.join(__dirname, 'Narnia' + name + 'Deployment.json'), 'utf8')
    policies[name] = JSON.parse(source.replaceAll('ACCOUNT_ID', account))
  }
  // DescribeStackEvents returns newest first. Never reuse a deleted resource's ID.
  for (const [id, type, pattern] of [
    ['Api', 'AWS::ApiGatewayV2::Api', /^[a-z0-9]+$/],
    ['Access', 'AWS::CloudFront::OriginAccessControl', /^[A-Z0-9]+$/]
  ]) {
    const event = events.find(e => e.LogicalResourceId === id)
    if (!event || event.ResourceStatus === 'DELETE_COMPLETE') continue
    assert.equal(event.ResourceType, type)
    // A failed creation can stop before AWS assigns a physical identifier.
    // Never search older events for a replacement ID.
    if (!event.PhysicalResourceId && ['CREATE_FAILED', 'CREATE_IN_PROGRESS'].includes(event.ResourceStatus)) continue
    assert.match(event.PhysicalResourceId, pattern)
    if (id === 'Api') {
      policies.Api.Statement.push({
        Sid: 'CleanupCurrentApi', Effect: 'Allow', Action: ['apigateway:GET', 'apigateway:DELETE'],
        Resource: 'arn:aws:apigateway:us-east-1::/apis/' + event.PhysicalResourceId
      })
    } else {
      policies.CloudFront.Statement.push({
        Sid: 'ManageCurrentOAC', Effect: 'Allow',
        Action: ['cloudfront:UpdateOriginAccessControl', 'cloudfront:DeleteOriginAccessControl'],
        Resource: 'arn:aws:cloudfront::' + account + ':origin-access-control/' + event.PhysicalResourceId
      })
    }
  }
  const size = name => JSON.stringify(policies[name]).length
  const inline = ['CloudFront', 'Compute', 'Cognito', 'Logs', 'Storage'].reduce((n, key) => n + size(key), 0)
  assert.ok(inline <= 10240 && size('Api') <= 6144 && size('Iam') <= 6144, 'IAM policy size exceeded')
  return { policies, inline }
}

function current(aws) {
  const account = aws('sts', 'get-caller-identity').Account
  let stack
  try {
    stack = aws('cloudformation', 'describe-stacks', '--stack-name', 'narnia').Stacks[0]
  } catch (error) {
    if (!/\(ValidationError\) when calling the DescribeStacks operation: Stack with id narnia does not exist\s*$/.test(error.stderr || '')) throw error
    return { status: 'NO_STACK', account, ...prepare(account, []) }
  }
  assert.equal(stack.StackName, 'narnia')
  assert.ok(stack.StackId.startsWith('arn:aws:cloudformation:us-east-1:' + account + ':stack/narnia/'))
  if (stack.StackStatus === 'DELETE_COMPLETE') return { status: 'NO_STACK', account, ...prepare(account, []) }
  const events = aws('cloudformation', 'describe-stack-events', '--stack-name', stack.StackId,
    '--query', "StackEvents[?LogicalResourceId=='Api' || LogicalResourceId=='Access']")
  assert.ok(Array.isArray(events))
  return { status: stack.StackStatus, account, ...prepare(account, events, stack.StackId) }
}

function generate(aws, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const names = ['Api', 'CloudFront', 'Compute']
  const file = name => path.join(dir, 'Narnia' + name + 'Deployment.json')
  // Keep earlier files out of the copy paths even if STS or CloudFormation fails.
  for (const name of names) {
    if (fs.existsSync(file(name))) fs.renameSync(file(name), file(name) + '.previous')
  }
  const result = current(aws)
  for (const name of names) {
    fs.writeFileSync(file(name) + '.tmp', JSON.stringify(result.policies[name], null, 2) + '\n')
  }
  for (const name of names) fs.renameSync(file(name) + '.tmp', file(name))
  return result
}

if (require.main === module) {
  const aws = (...args) => JSON.parse(execFileSync('aws', [...args, '--profile', 'narnia',
    '--region', 'us-east-1', '--output', 'json', '--no-cli-pager'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  const dir = path.join(__dirname, '..', '..', '.deployment-policies')
  const { status, account, policies, inline } = generate(aws, dir)
  console.log(account, status, dir)
  console.log('Inline size:', inline, 'Managed API size:', JSON.stringify(policies.Api).length)
}
module.exports = prepare
module.exports.generate = generate
