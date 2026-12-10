// 零依赖 CDP 驱动：Node 22 内置 WebSocket/fetch + 系统 Chromium，仅用于本地端到端核验。
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function launchChrome() {
  const userDir = await mkdtemp(join(tmpdir(), 'fiber-e2e-'))
  const chrome = spawn(
    '/usr/bin/chromium',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=0`,
      `--user-data-dir=${userDir}`,
      '--about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('等待 Chromium DevTools 端口超时')), 20000)
    chrome.stderr.on('data', (chunk) => {
      const text = String(chunk)
      const match = text.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    chrome.on('exit', (code) => reject(new Error(`Chromium 提前退出，code=${code}`)))
  })

  const httpBase = endpoint.replace('ws://', 'http://').replace(/\/devtools.*$/, '')
  const version = await (await fetch(`${httpBase}/json/version`)).json()
  const browserWs = version.webSocketDebuggerUrl

  const ws = new WebSocket(browserWs)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let nextId = 1
  const pending = new Map()
  const listeners = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
    } else if (message.method) {
      for (const callback of listeners.get(message.method) ?? []) callback(message.params)
    }
  })

  function send(method, params = {}) {
    const id = nextId++
    ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  }

  function on(method, callback) {
    const set = listeners.get(method) ?? new Set()
    set.add(callback)
    listeners.set(method, set)
    return () => set.delete(callback)
  }

  async function newPage() {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })

    function sessionSend(method, params = {}) {
      const id = nextId++
      ws.send(JSON.stringify({ id, method, params, sessionId }))
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
    }

    const sessionListeners = new Map()
    on('Target.attachedToTarget', () => {})
    ws.addEventListener('message', function handler(event) {
      const message = JSON.parse(event.data)
      if (message.sessionId === sessionId && message.method) {
        for (const callback of sessionListeners.get(message.method) ?? []) callback(message.params)
      }
    })
    function sessionOn(method, callback) {
      const set = sessionListeners.get(method) ?? new Set()
      set.add(callback)
      sessionListeners.set(method, set)
    }

    await sessionSend('Page.enable')
    await sessionSend('Runtime.enable')
    return {
      sessionId,
      targetId,
      send: sessionSend,
      on: sessionOn,
      async navigate(url) {
        await sessionSend('Page.navigate', { url })
      },
      async eval(expression) {
        const result = await sessionSend('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
        })
        if (result.exceptionDetails) {
          throw new Error(result.exceptionDetails.exception?.description ?? '页面脚本异常')
        }
        return result.result.value
      },
      async close() {
        await send('Target.closeTarget', { targetId })
      },
    }
  }

  return {
    newPage,
    async close() {
      ws.close()
      chrome.kill('SIGTERM')
      await new Promise((resolve) => setTimeout(resolve, 300))
      try {
        chrome.kill('SIGKILL')
      } catch {
        // 进程已退出
      }
      await rm(userDir, { recursive: true, force: true, maxRetries: 3 })
    },
  }
}

export async function waitFor(page, condition, { timeout = 15000, label = '条件' } = {}) {
  const expression =
    typeof condition === 'string' ? condition : `(${condition.toString()})()`
  const deadline = Date.now() + timeout
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = await page.eval(expression)
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`等待「${label}」超时：${lastError?.message ?? ''}`)
}
