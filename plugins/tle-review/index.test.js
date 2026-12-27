import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import plugin, { createReviewHandler, runProgram } from './index.js'

const OWNER = '100000000000000001'
const STRANGER = '100000000000000002'
const HIDDEN = 'a value that must stay hidden'

function setup(result = { code: 0, stdout: '沒有待回答的項目\n', stderr: '' }) {
  const calls = []
  const logged = []
  const handler = createReviewHandler({
    ownerIds: [OWNER],
    command: ['node', 'main.ts'],
    run: async (...call) => {
      calls.push(call)
      return result
    },
    log: (message) => logged.push(message),
  })
  return { handler, calls, logged }
}

const fromOwner = (args) => ({ channel: 'discord', senderId: OWNER, args })

test('starts the configured command with the sender and the words', async () => {
  const { handler, calls } = setup()

  const reply = await handler(fromOwner(' approve 12  title=告五人 巡迴 '))

  assert.deepEqual(calls, [
    [
      'node',
      [
        'main.ts',
        'review',
        '--by',
        `discord:${OWNER}`,
        'approve',
        '12',
        'title=告五人',
        '巡迴',
      ],
    ],
  ])
  assert.deepEqual(reply, { text: '沒有待回答的項目' })
})

test('sends no words when the message has none', async () => {
  for (const args of [undefined, '', '  ']) {
    const { handler, calls } = setup()
    await handler(fromOwner(args))
    assert.deepEqual(calls[0][1].slice(2), ['--by', `discord:${OWNER}`])
  }
})

test('refuses everyone but the owner on Discord and starts nothing', async () => {
  const requests = [
    { channel: 'discord', senderId: STRANGER, args: 'list' },
    { channel: 'discord', senderId: STRANGER, args: `--by discord:${OWNER} list` },
    { channel: 'discord', senderId: STRANGER, args: 'list', senderIsOwner: true },
    { channel: 'discord', senderId: undefined, args: 'list' },
    { channel: 'discord', senderId: '', args: 'list' },
    { channel: 'telegram', senderId: OWNER, args: 'list' },
    { channel: undefined, senderId: OWNER, args: 'list' },
  ]
  for (const request of requests) {
    const { handler, calls } = setup()
    assert.deepEqual(await handler(request), { text: '你沒有權限使用這個指令。' })
    assert.deepEqual(calls, [])
  }
})

test('shows a refusal of the command', async () => {
  const { handler, logged } = setup({
    code: 2,
    stdout: '還缺少欄位：city\n',
    stderr: '',
  })

  assert.deepEqual(await handler(fromOwner('approve 12')), {
    text: '還缺少欄位：city',
  })
  assert.deepEqual(logged, [])
})

test('keeps a failure out of the reply and in the log', async () => {
  for (const code of [1, 'ENOENT', 'SIGKILL', null]) {
    const { handler, logged } = setup({
      code,
      stdout: 'partial',
      stderr: `cannot connect, ${HIDDEN}`,
    })

    const { text } = await handler(fromOwner('list'))

    assert.equal(text, '指令執行失敗，原因在 Gateway 的 log。')
    assert.equal(logged.length, 1)
    assert.match(logged[0], /cannot connect/)
    assert.match(logged[0], new RegExp(String(code)))
  }
})

const PRINT = [
  '-e',
  'process.stdout.write(JSON.stringify({ args: process.argv.slice(1), env: process.env }))',
  '--',
]

test('passes shell characters as plain arguments of a real process', async () => {
  const handler = createReviewHandler({
    ownerIds: [OWNER],
    command: [process.execPath, ...PRINT],
    run: runProgram,
    log: assert.fail,
  })

  const { text } = await handler(fromOwner('show 1; echo a ~ $(id) `id` | cat'))

  assert.deepEqual(JSON.parse(text).args, [
    'review',
    '--by',
    `discord:${OWNER}`,
    'show',
    '1;',
    'echo',
    'a',
    '~',
    '$(id)',
    '`id`',
    '|',
    'cat',
  ])
})

test('gives a real process only PATH and HOME', async () => {
  process.env.TLE_REVIEW_TEST_VALUE = HIDDEN
  try {
    const { stdout } = await runProgram(process.execPath, PRINT)
    const names = Object.keys(JSON.parse(stdout).env)
    assert.deepEqual(
      names.filter((name) => name !== '__CF_USER_TEXT_ENCODING').sort(),
      ['HOME', 'PATH'],
    )
  } finally {
    delete process.env.TLE_REVIEW_TEST_VALUE
  }
})

test('reports the exit code, a missing program and a timeout', async () => {
  const exit = await runProgram(process.execPath, [
    '-e',
    'process.stderr.write("bad"); process.exitCode = 2',
  ])
  assert.deepEqual(exit, { code: 2, stdout: '', stderr: 'bad' })

  const missing = await runProgram('/no/such/program', [])
  assert.equal(missing.code, 'ENOENT')

  const slow = await runProgram(
    process.execPath,
    ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'],
    200,
  )
  assert.equal(slow.code, 'SIGKILL')
})

function register(pluginConfig) {
  const commands = []
  plugin.register({
    pluginConfig,
    logger: { error: () => {} },
    registerCommand: (command) => commands.push(command),
  })
  return commands
}

test('registers one command for Discord and nothing else', async () => {
  const [command, ...others] = register({
    ownerIds: [OWNER],
    command: [process.execPath, ...PRINT],
  })

  assert.deepEqual(others, [])
  assert.equal(command.name, 'tle-review')
  assert.equal(command.acceptsArgs, true)
  assert.deepEqual(command.channels, ['discord'])
  assert.notEqual(command.requireAuth, false)
  assert.equal(command.agentPromptGuidance, undefined)
  const reply = await command.handler(fromOwner('list'))
  assert.deepEqual(Object.keys(reply), ['text'])
  assert.match(reply.text, /"list"/)
})

test('does not load without an owner and a command', () => {
  for (const config of [
    undefined,
    {},
    { ownerIds: [], command: ['node'] },
    { ownerIds: [OWNER], command: [] },
    { ownerIds: [OWNER] },
  ])
    assert.throws(() => register(config), /ownerIds.*command/)
})

test('has a manifest that asks for the same settings', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('./openclaw.plugin.json', import.meta.url), 'utf8'),
  )
  const { properties, required, additionalProperties } = manifest.configSchema

  assert.equal(manifest.id, plugin.id)
  assert.deepEqual(required, ['ownerIds', 'command'])
  assert.equal(additionalProperties, false)
  assert.equal(properties.ownerIds.minItems, 1)
  assert.equal(properties.command.minItems, 1)
  const ownerId = new RegExp(properties.ownerIds.items.pattern)
  assert.match(OWNER, ownerId)
  for (const id of ['', '*', '1234', `${OWNER} `, `discord:${OWNER}`])
    assert.doesNotMatch(id, ownerId)
})
