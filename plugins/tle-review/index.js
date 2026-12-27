import { execFile } from 'node:child_process'

const TIMEOUT_MS = 30_000
const REFUSED = '你沒有權限使用這個指令。'
const FAILED = '指令執行失敗，原因在 Gateway 的 log。'

/**
 * Runs one program without a shell. It gets only PATH and HOME from the environment.
 * @returns {Promise<{ code: number | string | null, stdout: string, stderr: string }>} `code` is the exit code, or the error or signal that ended the program.
 */
export function runProgram(file, args, timeout = TIMEOUT_MS) {
  const { PATH, HOME } = process.env
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { env: { PATH, HOME }, timeout, killSignal: 'SIGKILL' },
      (error, stdout, stderr) =>
        resolve({
          code: error ? (error.code ?? error.signal ?? null) : 0,
          stdout,
          stderr,
        }),
    )
  })
}

/** Creates the handler of `/tle-review`: checks the sender that OpenClaw supplies, then hands the words of the message to the review command. */
export function createReviewHandler({ ownerIds, command, run, log }) {
  const [file, ...fixedArgs] = command
  return async ({ channel, senderId, args = '' }) => {
    if (channel !== 'discord' || !ownerIds.includes(senderId))
      return { text: REFUSED }
    const words = args.split(/\s+/).filter(Boolean)
    const { code, stdout, stderr } = await run(file, [
      ...fixedArgs,
      'review',
      '--by',
      `discord:${senderId}`,
      ...words,
    ])
    if (code === 0 || code === 2) return { text: stdout.trim() }
    log(`tle-review: the command ended with ${code}: ${stderr.trim()}`)
    return { text: FAILED }
  }
}

export default {
  id: 'tle-review',
  name: 'TLE Review',
  description:
    'Answers the open questions of tw-live-events from Discord, without an LLM',
  register(api) {
    const { ownerIds, command } = api.pluginConfig ?? {}
    if (!ownerIds?.length || !command?.length)
      throw new Error('tle-review needs ownerIds and command in its config')
    api.registerCommand({
      name: 'tle-review',
      description: '回答台灣音樂演出資料的待審項目',
      acceptsArgs: true,
      channels: ['discord'],
      handler: createReviewHandler({
        ownerIds,
        command,
        run: runProgram,
        log: (message) => api.logger.error(message),
      }),
    })
  },
}
