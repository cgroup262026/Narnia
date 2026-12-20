const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const prepare = require('../infra/prepare-policies.cjs')
const account = '123456789012'
const StackId = 'arn:aws:cloudformation:us-east-1:' + account + ':stack/narnia/test'
const api = { StackId, LogicalResourceId: 'Api', ResourceType: 'AWS::ApiGatewayV2::Api',
  PhysicalResourceId: 'abc123def4', ResourceStatus: 'DELETE_FAILED' }
const access = { StackId, LogicalResourceId: 'Access', ResourceType: 'AWS::CloudFront::OriginAccessControl',
  PhysicalResourceId: 'EXAMPLE123', ResourceStatus: 'CREATE_COMPLETE' }

test('stage tagging and rollback permissions match the two failed paths', () => {
  const { policies } = prepare(account, [api, access])
  const base = 'arn:aws:apigateway:us-east-1::/apis/'
  const wildcard = policies.Api.Statement.filter(s => [s.Action].flat().includes('apigateway:*'))
  assert.equal(wildcard.length, 1)
  const [tag] = wildcard
  assert.equal(tag.Effect, 'Allow')
  assert.equal(tag.Resource, base + '*/stages')
  assert.deepEqual(tag.Condition, {
    StringEquals: { 'aws:RequestTag/Project': 'narnia' },
    StringLike: { 'apigateway:Request/AccessLoggingDestination':
      'arn:aws:logs:us-east-1:' + account + ':log-group:narnia-Requests-*' }
  })
  assert.doesNotMatch(JSON.stringify(policies.Api), /apigateway:(Un)?TagResource/)
  const cleanup = policies.Api.Statement.find(s => s.Sid === 'CleanupCurrentApi')
  assert.deepEqual(cleanup, { Sid: 'CleanupCurrentApi', Effect: 'Allow',
    Resource: base + api.PhysicalResourceId, Action: ['apigateway:GET', 'apigateway:DELETE'] })
  const oac = policies.CloudFront.Statement.find(s => s.Action.includes('cloudfront:DeleteOriginAccessControl'))
  assert.equal(oac.Resource, 'arn:aws:cloudfront::123456789012:origin-access-control/EXAMPLE123')
  assert.ok(!JSON.stringify(policies).includes('ACCOUNT_ID'))
})

test('deleted IDs are not granted access again', () => {
  const events = [api, access].map(e => ({ ...e, ResourceStatus: 'DELETE_COMPLETE' }))
  assert.deepEqual(prepare(account, [...events, api, access]), prepare(account, []))
})

test('reject foreign stacks and wildcard identifiers', () => {
  assert.throws(() => prepare(account, [{ ...api, StackId: StackId.replace('narnia', 'other') }]))
  assert.throws(() => prepare(account, [{ ...access, PhysicalResourceId: '*' }]))
  assert.throws(() => prepare(account, [api, { ...access, StackId: StackId + '-previous' }]))
})

test('no fallback to an old ID before a new resource is assigned an ID', () => {
  const failed = { ...api, PhysicalResourceId: undefined, ResourceStatus: 'CREATE_FAILED' }
  assert.deepEqual(prepare(account, [failed, api]), prepare(account, []))
  assert.throws(() => prepare(account, [{ ...api, PhysicalResourceId: undefined }]))
})

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'narnia-policy-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
function existing(service, op, flag, id) {
  if (service === 'sts') return { Account: account }
  assert.equal(service, 'cloudformation')
  if (op === 'describe-stacks') return { Stacks: [{StackName:'narnia', StackId, StackStatus:'ROLLBACK_FAILED'}] }
  assert.equal(op, 'describe-stack-events')
  assert.equal(id, StackId)
  return [api, access]
}

test('fresh deployment clears old recovery grants after confirmed stack deletion', t => {
  const dir = sandbox(t)
  prepare.generate(existing, dir)
  const result = prepare.generate((service, op) => {
    if (service === 'sts') return { Account: account }
    assert.equal(op, 'describe-stacks')
    throw { stderr: 'An error occurred (ValidationError) when calling the DescribeStacks operation: Stack with id narnia does not exist\r\n' }
  }, dir)
  assert.equal(result.status, 'NO_STACK')
  for (const name of ['Api','Compute','CloudFront']) {
    const data = fs.readFileSync(path.join(dir, 'Narnia'+name+'Deployment.json'), 'utf8')
    assert.doesNotMatch(data, /abc123def4|EXAMPLE123|ACCOUNT_ID|CleanupCurrentApi|ManageCurrentOAC/)
    assert.deepEqual(JSON.parse(data), prepare(account, []).policies[name])
  }
})

test('authentication, access and validation errors leave no stale output at copy paths', t => {
  const dir = sandbox(t)
  for (const failure of ['get-caller-identity', 'describe-stacks', 'describe-stack-events']) {
    prepare.generate(existing, dir)
    assert.throws(() => prepare.generate((...args) => {
      if (args[1] === failure) throw new Error('AccessDenied')
      return existing(...args)
    }, dir), /AccessDenied/)
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.json')), [])
  }
})
