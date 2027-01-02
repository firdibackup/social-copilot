import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfigError } from './errors'
import { IMAGE_CHANNELS, readChannelConfig, type ChannelConfig } from './image-channel-options'
import { channelSkip, clearChannelSkip } from './image-channel-status'
import {
  chatCompletion,
  chatWithTools,
  generateImage,
  geminiAspectRatio,
  isQuotaError,
  readChatAnswer,
  readImageStream,
  readSearchResults,
  sourceTitle,
  RouterApiError,
  imageQuotaSpentUntil,
  routerQuotaUntil,
  shortLimitWait,
  webSearch,
  type ChatMessage,
  type ToolSchema,
  imageChannelsOpenIn,
  isLoginLapsed,
  isRefusedPrompt,
} from './nine-router'

const channels = vi.hoisted(() => ({ current: null as ChannelConfig | null, text: null as string | null }))
vi.mock('./app-settings', async (original) => ({
  ...(await original<typeof import('./app-settings')>()),
  imageChannels: vi.fn(async () => channels.current),
  textModel: vi.fn(async () => channels.text ?? process.env.ROUTER_MODEL),
}))
/** Admin › Saluran gambar as stored; null is the owner's funnel, Gemini VPS → Antigravity → ChatGPT. */
const useChannels = (stored: unknown) => {
  channels.current = readChannelConfig(stored)
}
const CHATGPT_FIRST = { order: ['chatgpt', 'antigravity', 'gemini_vps'] }

const MESSAGES: ChatMessage[] = [{ role: 'user', content: 'Halo' }]
const fetchMock = vi.fn<typeof fetch>()

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => error)

beforeEach(() => {
  vi.stubEnv('ROUTER_API_BASE_URL', 'https://router.example/v1/')
  vi.stubEnv('ROUTER_API_KEY', 'secret-key')
  vi.stubEnv('ROUTER_MODEL', 'cc/claude-haiku-4-5-20251001')
  vi.stubGlobal('fetch', fetchMock)
  useChannels(null)
  for (const channel of IMAGE_CHANNELS) clearChannelSkip(channel)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('chatCompletion', () => {
  it('preserves explicit cancellation instead of turning it into a retryable provider error', async () => {
    const controller = new AbortController()
    const reason = new Error('cancelled by owner')
    controller.abort(reason)
    fetchMock.mockRejectedValue(reason)
    await expect(chatCompletion(MESSAGES, 'model', controller.signal)).rejects.toBe(reason)
  })

  it('posts a non-streaming request with the key in the header', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] }))

    await expect(chatCompletion(MESSAGES)).resolves.toBe('{"ok":true}')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://router.example/v1/chat/completions')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret-key')
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'cc/claude-haiku-4-5-20251001',
      messages: MESSAGES,
      stream: false,
      max_tokens: 16_000,
    })
  })

  it('carries the provider message and the HTTP status', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { message: '[codex/gpt-5.4-mini] [400]: not supported' } }, 400))

    const error = await failure(chatCompletion(MESSAGES))

    expect(error).toBeInstanceOf(RouterApiError)
    expect(error).toMatchObject({ status: 400, message: '[codex/gpt-5.4-mini] [400]: not supported' })
  })

  it('falls back to the status when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('Bad gateway', { status: 502 }))

    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({ status: 502, message: 'HTTP 502' })
  })

  it('reports a network failure as status 0 without echoing the URL', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed: https://router.example/v1/chat/completions'))

    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({
      status: 0,
      message: '9Router tidak bisa dihubungi (TypeError)',
    })
  })

  it('reports a timeout as status 0', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))

    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({
      status: 0,
      message: '9Router tidak bisa dihubungi (TimeoutError)',
    })
  })

  it('treats a 200 without content as an error', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [] }))

    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({ status: 200, message: 'Respons 9Router tanpa isi' })
  })

  it('names the missing variable before calling 9Router', async () => {
    vi.stubEnv('ROUTER_API_KEY', '')

    await expect(chatCompletion(MESSAGES)).rejects.toThrow(ConfigError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("the admin's text model", () => {
  const LAPSED = { error: { message: '[claude/claude-sonnet-5-6] [401]: {"type":"error","error":{"type":"authentication_error"}} (reset after 1m 55s)' } }
  const answer = () => jsonResponse({ choices: [{ message: { content: 'jadi' } }] })
  const asked = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model)
  beforeEach(() => {
    channels.text = 'cc/claude-sonnet-5-6'
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    channels.text = null
  })

  it.each([
    ['a completion', () => chatCompletion(MESSAGES), 'jadi'],
    ['a chat turn', () => chatWithTools(MESSAGES, []), { content: 'jadi', toolCalls: [] }],
  ])('hands %s to ROUTER_MODEL when its login has lapsed', async (_, ask, expected) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(LAPSED, 503)).mockResolvedValueOnce(answer())
    await expect(ask()).resolves.toEqual(expected)
    expect(asked()).toEqual(['cc/claude-sonnet-5-6', 'cc/claude-haiku-4-5-20251001'])
  })

  it('goes to another provider when the login of ROUTER_MODEL has lapsed too, and only then', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(LAPSED, 503)).mockResolvedValueOnce(jsonResponse(LAPSED, 503)).mockResolvedValueOnce(answer())
    await expect(chatCompletion(MESSAGES)).resolves.toBe('jadi')
    expect(asked()).toEqual(['cc/claude-sonnet-5-6', 'cc/claude-haiku-4-5-20251001', 'cx/gpt-6.3-astra'])
    fetchMock.mockReset().mockResolvedValueOnce(jsonResponse(LAPSED, 503)).mockResolvedValue(jsonResponse({ error: { message: 'Invalid request' } }, 400))
    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({ status: 400 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('never answers for a model asked for by name, so Tes shows what is really wrong', async () => {
    fetchMock.mockResolvedValue(jsonResponse(LAPSED, 503))
    const error = await failure(chatCompletion(MESSAGES, 'cc/claude-sonnet-5-6'))
    expect(isLoginLapsed(error)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not ask again when 9Router itself is away', async () => {
    fetchMock.mockRejectedValue(new TypeError('down'))
    await expect(chatCompletion(MESSAGES)).rejects.toMatchObject({ status: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('tells a lapsed login from other refusals', () => {
    expect(isLoginLapsed(new RouterApiError('No active credentials for provider: claude', 404))).toBe(true)
    expect(isLoginLapsed(new RouterApiError('[claude/x] [429]: limit', 503))).toBe(false)
    expect(isLoginLapsed(new RouterApiError('Invalid API key', 401))).toBe(false)
  })
})

describe('readImageStream', () => {
  const sse = (...events: [string, unknown][]) =>
    events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')

  it('returns the image of the done event after the progress events', () => {
    const stream = sse(
      ['progress', { stage: 'response.created', bytesReceived: 1443 }],
      ['progress', { stage: 'response.image_generation_call.generating', bytesReceived: 3560 }],
      ['done', { created: 1792134374, data: [{ b64_json: 'AAAA' }] }],
    )

    expect(readImageStream(stream)).toBe('AAAA')
  })

  it('turns an error event into a RouterApiError with its message', () => {
    const stream = sse(['progress', { stage: 'response.created' }], ['error', { message: 'Account may not be entitled' }])

    const error = (() => {
      try {
        readImageStream(stream)
      } catch (caught) {
        return caught
      }
    })()

    expect(error).toBeInstanceOf(RouterApiError)
    expect(error).toMatchObject({ status: 200, message: 'Account may not be entitled' })
  })

  it('reads a plain JSON answer too', () => {
    expect(readImageStream('{"created":1,"data":[{"b64_json":"BBBB"}]}')).toBe('BBBB')
  })

  it('fails when the stream ends without an image', () => {
    expect(() => readImageStream(sse(['progress', { stage: 'response.created' }]))).toThrow('Stream gambar selesai tanpa gambar')
  })
})

describe('generateImage', () => {
  const stream = 'event: done\ndata: {"data":[{"b64_json":"CCCC"}]}\n\n'

  it('asks for SSE and JPEG with the first channel\'s model, sending input images only when there are some', async () => {
    useChannels(CHATGPT_FIRST)
    fetchMock.mockResolvedValue(new Response(stream, { headers: { 'content-type': 'text/event-stream' } }))

    await expect(generateImage({ prompt: 'Kucing', size: '1088x1360', images: [] })).resolves.toBe('CCCC')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://router.example/v1/images/generations')
    expect(new Headers(init?.headers).get('accept')).toBe('text/event-stream')
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'cx/gpt-image-2.5-sunburst',
      prompt: 'Kucing',
      n: 1,
      size: '1088x1360',
      quality: 'auto',
      background: 'auto',
      image_detail: 'high',
      output_format: 'jpeg',
    })
  })

  it('uses the model set for the channel and passes the input images', async () => {
    useChannels({ ...CHATGPT_FIRST, models: { chatgpt: 'cx/gpt-image-2.5-flare' } })
    fetchMock.mockResolvedValue(new Response(stream))

    await generateImage({ prompt: 'Kucing', size: '1024x1024', images: ['data:image/jpeg;base64,AAAA'] })

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      model: 'cx/gpt-image-2.5-flare',
      images: ['data:image/jpeg;base64,AAAA'],
    })
  })

  it('asks a Gemini model for the closest aspect ratio, which 9Router passes on', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))

    await expect(generateImage({ prompt: 'Kucing', size: '1088x1360', images: [] }, 'ag/gemini-3.1-flash-image')).resolves.toBe('GGGG')

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ model: 'ag/gemini-3.1-flash-image', size: '1088x1360', aspect_ratio: '4:5' })
  })

  it('reports a rejected model with its HTTP status and 9Router message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { message: "[codex/gpt-5.5-image] [400]: The 'gpt-5.5' model is not supported" } }, 400),
    )

    const error = await failure(generateImage({ prompt: 'Kucing', size: '1024x1024', images: [] }))

    expect(error).toBeInstanceOf(RouterApiError)
    expect(error).toMatchObject({ status: 400, message: expect.stringContaining('not supported') })
  })
})

describe('image channels', () => {
  const request = { prompt: 'Kucing', size: '1088x1360', images: [] }
  const exhausted = (model: string) =>
    jsonResponse({ error: { message: `[${model}] [429]: You have exhausted your capacity on this model.` } }, 429)
  const sentModels = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  const urls = () => fetchMock.mock.calls.map(([url]) => String(url))

  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))

  it('skips Google Gemini VPS while it is not set up and draws with Antigravity first', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))

    await expect(generateImage(request)).resolves.toBe('GGGG')

    expect(sentModels()).toEqual([expect.objectContaining({ model: 'ag/gemini-3.1-flash-image', aspect_ratio: '4:5' })])
  })

  it('asks the channel a request names first, while it is switched on', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
    await generateImage({ ...request, first: 'chatgpt' })
    await generateImage({ ...request, first: 'gemini_vps' })
    expect(sentModels().map(({ model }) => model)).toEqual(['cx/gpt-image-2.5-sunburst', 'ag/gemini-3.1-flash-image'])
  })

  describe('with Google Gemini VPS set up', () => {
    // Google Gemini VPS is asked through node:http, not fetch, so it gets a real local server.
    type Reply = { status?: number; body: unknown }
    let replies: Reply[] = []
    let asked: { url: string; key: string | undefined; body: { contents: { parts: Record<string, unknown>[] }[] } }[] = []
    const server = createServer((incoming, response) => {
      const chunks: Buffer[] = []
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk))
      incoming.on('end', () => {
        asked.push({ url: incoming.url ?? '', key: incoming.headers['x-goog-api-key'] as string | undefined, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) })
        const reply = replies.length > 1 ? replies.shift()! : replies[0]
        response.writeHead(reply?.status ?? 200, { 'content-type': 'application/json' })
        response.end(JSON.stringify(reply?.body ?? {}))
      })
    })
    const image = (data: string): Reply => ({ body: { candidates: [{ content: { parts: [{ inlineData: { data } }] } }] } })

    beforeAll(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)))
    afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))
    beforeEach(() => {
      replies = []
      asked = []
      vi.stubEnv('GEMINI_VPS_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
      vi.stubEnv('GEMINI_VPS_KEY', 'vps-key')
    })

    it('asks it first in Gemini\'s format with the key in the header, input images inline', async () => {
      replies = [{ body: { candidates: [{ content: { parts: [{ text: 'Ini gambarnya' }, { inlineData: { mimeType: 'image/png', data: 'VVVV' } }] } }] } }]

      await expect(generateImage({ ...request, images: ['data:image/jpeg;base64,AAAA'] })).resolves.toBe('VVVV')

      expect(asked).toHaveLength(1)
      expect(asked[0].url).toBe('/v1beta/models/gemini-auto:generateContent')
      expect(asked[0].key).toBe('vps-key')
      const parts = asked[0].body.contents[0].parts
      expect(parts[0].text).toContain('4:5 aspect ratio')
      expect(parts[1]).toEqual({ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('moves on when Google turns the cookie down or the limit is used, and leaves it out until it may draw', async () => {
      replies = [
        { status: 503, body: { error: { code: 503, message: "Usage limit exceeded for model 'gemini-3-pro'. Quota for this model resets at 2026-12-25 23:00:00 WIB (in 3h 44m).", status: 'UNAVAILABLE' } } },
        image('VVVV'),
      ]
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
      await expect(generateImage(request)).resolves.toBe('GGGG')
      expect(channelSkip('gemini_vps')?.kind).toBe('limit_habis')

      fetchMock.mockReset()
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
      await expect(generateImage(request)).resolves.toBe('GGGG')
      expect(urls()).toEqual(['https://router.example/v1/images/generations'])
      expect(asked).toHaveLength(1)
    })

    it('reports its own failure as a 503 the slide queue retries, when no other channel is on', async () => {
      useChannels({ enabled: { antigravity: false, chatgpt: false } })
      replies = [{ body: { candidates: [{ content: { parts: [{ text: 'Apakah Anda sudah masuk?' }] } }] } }]

      const error = await failure(generateImage(request))

      expect(error).toBeInstanceOf(RouterApiError)
      expect(error).toMatchObject({ status: 503, message: expect.stringContaining('sudah masuk') })
      expect(channelSkip('gemini_vps')?.kind).toBe('cookie_kosong')
    })

    it('takes turns in round robin', async () => {
      useChannels({ mode: 'round_robin' })
      replies = [image('VVVV')]
      fetchMock.mockImplementation(async () => jsonResponse({ data: [{ b64_json: 'RRRR' }] }))

      for (let image = 0; image < 3; image++) await generateImage(request)

      expect(asked).toHaveLength(1)
      expect(new Set(sentModels().map((body) => body.model))).toEqual(new Set(['ag/gemini-3.1-flash-image', 'cx/gpt-image-2.5-sunburst']))
    })
  })

  it('draws with ChatGPT when Antigravity has no quota left, and with Antigravity after ChatGPT\'s credit or an empty answer', async () => {
    fetchMock.mockResolvedValueOnce(exhausted('antigravity/gemini-3.1-flash-image'))
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
    await expect(generateImage(request)).resolves.toBe('SSSS')
    const [first, second] = sentModels()
    expect(first).toMatchObject({ model: 'ag/gemini-3.1-flash-image', aspect_ratio: '4:5' })
    expect(second.model).toBe('cx/gpt-image-2.5-sunburst')
    expect(second).not.toHaveProperty('aspect_ratio')

    useChannels(CHATGPT_FIRST)
    clearChannelSkip('antigravity')
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: { message: '[codex/gpt-image-2.5-sunburst] usage limit reached' } }, 400))
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
    await expect(generateImage(request)).resolves.toBe('GGGG')
    expect(sentModels()[1]).toMatchObject({ model: 'ag/gemini-3.1-flash-image', aspect_ratio: '4:5' })

    for (const channel of IMAGE_CHANNELS) clearChannelSkip(channel)
    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: '' }] }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
    await expect(generateImage(request)).resolves.toBe('GGGG')
    expect(sentModels().map((body) => body.model)).toEqual(['cx/gpt-image-2.5-sunburst', 'ag/gemini-3.1-flash-image'])
  })

  it('gives the last channel\'s error when every one is out of quota, then asks them all again rather than none', async () => {
    fetchMock.mockResolvedValueOnce(exhausted('antigravity/gemini-3.1-flash-image'))
    fetchMock.mockResolvedValueOnce(exhausted('codex/gpt-image-2.5-sunburst (reset after 10m 18s)'))

    const error = await failure(generateImage(request))

    expect(error).toMatchObject({ status: 429, message: expect.stringContaining('codex') })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(channelSkip('chatgpt')?.kind).toBe('limit_habis')

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
    await expect(generateImage(request)).resolves.toBe('GGGG')
    expect(channelSkip('antigravity')).toBeNull()
  })

  it('tells a service in trouble from a prompt the model turned down', () => {
    const answers = [
      new RouterApiError("[codex/x] [400]: The 'gpt-5.6-terra' model is not supported when using Codex with a ChatGPT account.", 400),
      new RouterApiError('Stream gambar selesai tanpa gambar', 200),
      new RouterApiError('The server is overloaded', 200),
      new RouterApiError('Your request was rejected by the safety system', 400),
    ]
    expect(answers.map(isRefusedPrompt)).toEqual([false, false, false, true])
  })

  it('goes on to the next channel after any failure for a caller that asks for it, but not after a refused prompt', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Bad gateway', { status: 502 }))
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
    await expect(generateImage({ ...request, everyChannel: true })).resolves.toBe('SSSS')

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(jsonResponse({ error: { message: '[antigravity/x] prompt blocked by safety system' } }, 400))
    const refused = await failure(generateImage({ ...request, everyChannel: true }))
    expect([isRefusedPrompt(refused), isRefusedPrompt(new RouterApiError('x', 502))]).toEqual([true, false])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('says how long until any image channel is open again', async () => {
    expect(await imageChannelsOpenIn()).toBe(0)
    fetchMock.mockResolvedValueOnce(exhausted('antigravity/gemini-3.1-flash-image'))
    fetchMock.mockResolvedValueOnce(exhausted('codex/gpt-image-2.5-sunburst (reset after 10m 18s)'))
    await failure(generateImage(request))
    const wait = await imageChannelsOpenIn()
    // Antigravity named no moment, so it is asked again after the usual five minutes: sooner than ChatGPT.
    expect(wait).toBeGreaterThan(4 * 60_000)
    expect(wait).toBeLessThanOrEqual(5 * 60_000)
  })

  it('asks only the given model, and leaves timeouts and server errors to the queue', async () => {
    fetchMock.mockResolvedValue(exhausted('antigravity/gemini-3.1-flash-image'))
    await expect(failure(generateImage(request, 'ag/gemini-3.1-flash-image'))).resolves.toMatchObject({ status: 429 })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockReset()
    fetchMock.mockResolvedValue(new Response('Bad gateway', { status: 502 }))
    await expect(failure(generateImage(request))).resolves.toMatchObject({ status: 502 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  describe('a short rate limit', () => {
    // As 9Router passed Gemini's refusal of a burst on 2026-12-23, weekly quota still full.
    const limited = (retryDelay: string, reset: string) =>
      jsonResponse({
        error: {
          message: `[antigravity/gemini-3.1-flash-image] [429]: {\n  "error": {\n    "code": 429,\n    "message": "You have exhausted your capacity on this model. Your quota will reset after 0s.",\n    "status": "RESOURCE_EXHAUSTED",\n    "details": [{ "reason": "RATE_LIMIT_EXCEEDED" }, { "retryDelay": "${retryDelay}" }]\n  }\n}\n (reset after ${reset})`,
        },
      }, 429)

    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('is waited out on Antigravity instead of spending ChatGPT', async () => {
      fetchMock.mockResolvedValueOnce(limited('0.295166591s', '2s'))
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))

      const image = generateImage(request)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2_000)

      await expect(image).resolves.toBe('GGGG')
      expect(sentModels().map((body) => body.model)).toEqual(['ag/gemini-3.1-flash-image', 'ag/gemini-3.1-flash-image'])
    })

    it('moves to ChatGPT after two more refusals', async () => {
      fetchMock.mockResolvedValueOnce(limited('0.3s', '2s'))
      fetchMock.mockResolvedValueOnce(limited('0.3s', '2s'))
      fetchMock.mockResolvedValueOnce(limited('0.3s', '4s'))
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
      const image = generateImage(request)
      await vi.advanceTimersByTimeAsync(20_000)
      await expect(image).resolves.toBe('SSSS')
      expect(sentModels().map((body) => body.model)).toEqual([
        'ag/gemini-3.1-flash-image',
        'ag/gemini-3.1-flash-image',
        'ag/gemini-3.1-flash-image',
        'cx/gpt-image-2.5-sunburst',
      ])
    })

    it('stops waiting when the slide is cancelled', async () => {
      fetchMock.mockResolvedValueOnce(limited('0.3s', '2s'))
      const controller = new AbortController()
      const image = failure(generateImage(request, undefined, controller.signal))
      await vi.advanceTimersByTimeAsync(0)
      controller.abort(new Error('dibatalkan'))
      await expect(image).resolves.toMatchObject({ message: 'dibatalkan' })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('remembers until when the weekly quota is spent and leaves Antigravity out until it draws again', async () => {
      // Google's answer once a free account's week is used (2026-12-23), 9Router's own retry hint after it.
      const spent = jsonResponse({
        error: {
          message: '[antigravity/gemini-3.1-flash-image] [429]: {"error": {"code": 429, "message": "You have exhausted your capacity on this model. Your quota will reset after 166h55m18s.", "details": [{"reason": "QUOTA_EXHAUSTED", "metadata": {"quotaResetTimeStamp": "2099-12-30T11:09:11Z"}}, {"retryDelay": "600918.95s"}]}}\n (reset after 5s)',
        },
      }, 429)
      fetchMock.mockResolvedValueOnce(spent)
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
      await expect(generateImage(request)).resolves.toBe('SSSS')
      expect(imageQuotaSpentUntil('ag/gemini-3.1-flash-image')).toBe('2099-12-30T11:09:11.000Z')
      expect(channelSkip('antigravity')?.until).toBe('2099-12-30T11:09:11.000Z')

      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'SSSS' }] }))
      await expect(generateImage(request)).resolves.toBe('SSSS')
      expect(sentModels().map((body) => body.model)).toEqual(['ag/gemini-3.1-flash-image', 'cx/gpt-image-2.5-sunburst', 'cx/gpt-image-2.5-sunburst'])

      // With ChatGPT off nothing else is left, so Antigravity is asked anyway; an image clears the mark.
      useChannels({ enabled: { chatgpt: false } })
      fetchMock.mockResolvedValueOnce(jsonResponse({ data: [{ b64_json: 'GGGG' }] }))
      await expect(generateImage(request)).resolves.toBe('GGGG')
      expect(imageQuotaSpentUntil('ag/gemini-3.1-flash-image')).toBeNull()
    })

    it('is told apart from a spent quota and other errors', () => {
      expect(shortLimitWait(new RouterApiError('[x] [429]: limit (reset after 2s)', 429))).toBe(2_000)
      expect(shortLimitWait(new RouterApiError('[x] [429]: "retryDelay": "0.3s" (reset after 4s)', 429))).toBe(4_000)
      expect(shortLimitWait(new RouterApiError('[x] [429]: "retryDelay": "60s" (reset after 2s)', 429))).toBeNull()
      expect(shortLimitWait(new RouterApiError('[codex/gpt-6-sol] [429]: The usage limit has been reached (reset after 10m 18s)', 429))).toBeNull()
      expect(shortLimitWait(new RouterApiError('[x] [429]: You have exhausted your capacity on this model.', 429))).toBeNull()
      expect(shortLimitWait(new RouterApiError('reset after 2s', 500))).toBeNull()
    })
  })

  it('knows a quota error from a timeout, and how long a spent 9Router channel waits', () => {
    expect(isQuotaError(new RouterApiError('Payment required', 402))).toBe(true)
    expect(isQuotaError(new RouterApiError('insufficient credits', 400))).toBe(true)
    expect(isQuotaError(new RouterApiError('HTTP 200', 200))).toBe(true)
    expect(isQuotaError(new RouterApiError('Permintaan ke 9Router melewati batas waktu', 0))).toBe(false)
    expect(isQuotaError(new RouterApiError('HTTP 500', 500))).toBe(false)
    expect(isQuotaError(new Error('quota'))).toBe(false)

    const now = Date.parse('2026-12-25T00:00:00Z')
    expect(routerQuotaUntil(new RouterApiError('[codex/x] [429]: usage limit (reset after 10m 18s)', 429), now)).toBe('2026-12-25T00:10:18.000Z')
    expect(routerQuotaUntil(new RouterApiError('insufficient credits', 400), now)).toBe('2026-12-25T00:05:00.000Z')
  })
})

describe('geminiAspectRatio', () => {
  it('picks the closest ratio Gemini draws', () => {
    expect(geminiAspectRatio('1088x1360')).toBe('4:5')
    expect(geminiAspectRatio('1122x1402')).toBe('4:5')
    expect(geminiAspectRatio('1024x1024')).toBe('1:1')
    expect(geminiAspectRatio('1024x1536')).toBe('2:3')
    expect(geminiAspectRatio('1536x1024')).toBe('3:2')
  })

  it('gives null for a size it cannot read', () => {
    expect(geminiAspectRatio('auto')).toBeNull()
    expect(geminiAspectRatio('0x100')).toBeNull()
  })
})

describe('readChatAnswer', () => {
  it('reads the text and the tool calls, dropping malformed calls', () => {
    const answer = readChatAnswer({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              { id: 'call-1', type: 'function', function: { name: 'web_search', arguments: '{"query":"kopi"}' } },
              { id: 'call-2', type: 'function', function: { name: 'check_content_status' } },
              { id: 'call-3', type: 'function', function: { name: '' } },
              { type: 'function', function: { name: 'no_id' } },
            ],
          },
        },
      ],
    })

    expect(answer).toEqual({
      content: '',
      toolCalls: [
        { id: 'call-1', type: 'function', function: { name: 'web_search', arguments: '{"query":"kopi"}' } },
        { id: 'call-2', type: 'function', function: { name: 'check_content_status', arguments: '{}' } },
      ],
    })
  })

  it('throws when there is neither text nor a call', () => {
    expect(() => readChatAnswer({ choices: [{ message: { content: ' ' } }] })).toThrow(RouterApiError)
    expect(() => readChatAnswer(null)).toThrow(RouterApiError)
  })
})

describe('chatWithTools', () => {
  const TOOL: ToolSchema = { type: 'function', function: { name: 'web_search', description: 'Cari', parameters: { type: 'object' } } }

  it('sends the tools with the conversation and reads the answer', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Halo juga' } }] }))

    await expect(chatWithTools(MESSAGES, [TOOL])).resolves.toEqual({ content: 'Halo juga', toolCalls: [] })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ messages: MESSAGES, tools: [TOOL], stream: false })
  })

  it('leaves tools out when there are none, and carries an error status', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { message: 'bad' } }, 400))

    await expect(failure(chatWithTools(MESSAGES, []))).resolves.toMatchObject({ status: 400, message: 'bad' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).not.toHaveProperty('tools')
  })

  describe('while it is being written', () => {
    const event = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
    /** The text in network chunks of `size` bytes, so events and letters are cut anywhere. */
    const streamOf = (text: string, size = 7) => {
      const bytes = new TextEncoder().encode(text)
      return new Response(new ReadableStream({
        start(controller) {
          for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size))
          controller.close()
        },
      }), { headers: { 'content-type': 'text/event-stream' } })
    }
    const ask = async (text: string) => {
      fetchMock.mockResolvedValue(streamOf(text))
      const shown: string[] = []
      const answer = await chatWithTools(MESSAGES, [TOOL], undefined, undefined, 'low', (written) => shown.push(written))
      return { shown, answer }
    }

    it('hands over the text so far and returns the whole answer', async () => {
      const { shown, answer } = await ask(event({ content: 'Kopi ☕' }) + event({ content: ' susu' }) + event({}, 'stop') + 'data: [DONE]\n\n')
      expect(shown).toEqual(['Kopi ☕', 'Kopi ☕ susu'])
      expect(answer).toEqual({ content: 'Kopi ☕ susu', toolCalls: [] })
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ stream: true, tools: [TOOL] })
    })

    it('puts split tool calls together, two at once too', async () => {
      const piece = (index: number, args: string, start?: { id: string; name: string }) =>
        event({ tool_calls: [{ index, ...(start ? { id: start.id, type: 'function' } : {}), function: { ...(start ? { name: start.name } : {}), arguments: args } }] })
      const { shown, answer } = await ask(
        piece(0, '', { id: 'a', name: 'web_search' }) + piece(0, '{"query":') + piece(1, '', { id: 'b', name: 'read_analytics' }) + piece(0, '"kopi"}') + event({}, 'tool_calls'),
      )
      expect(shown).toEqual([])
      expect(answer.toolCalls).toEqual([
        { id: 'a', type: 'function', function: { name: 'web_search', arguments: '{"query":"kopi"}' } },
        { id: 'b', type: 'function', function: { name: 'read_analytics', arguments: '{}' } },
      ])
    })

    it('never takes half an answer for a whole one, and keeps a busy provider recognisable', async () => {
      await expect(failure(ask(event({ content: 'Kopi su' })))).resolves.toMatchObject({ status: 0 })
      await expect(failure(ask('data: {"error":{"message":"[codex/gpt-6-sol] [429]: rate limit"}}\n\n'))).resolves.toMatchObject({ status: 429 })
    })

    it('reads a plain JSON answer, should 9Router not stream', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ choices: [{ message: { content: 'Halo' } }] }))
      await expect(chatWithTools(MESSAGES, [], undefined, undefined, undefined, () => {})).resolves.toEqual({ content: 'Halo', toolCalls: [] })
    })
  })
})

describe('readSearchResults', () => {
  it('prefers the page content over the snippet, flattened and cut, and stops at max', () => {
    const results = readSearchResults(
      {
        results: [
          { title: ' Tren kopi ', url: 'https://a.test', snippet: 'pendek', content: 'isi\n\npanjang', published_at: '2026-10-01' },
          { title: 'B', url: 'https://b.test', snippet: 'x'.repeat(2_000) },
          { url: 'https://kosong.test' },
          { title: 'Bahaya', url: 'javascript:alert(1)', snippet: 'jangan ditampilkan' },
          { title: 'C', url: 'https://c.test', snippet: 'c' },
        ],
      },
      2,
    )

    expect(results).toEqual([
      { title: 'Tren kopi', url: 'https://a.test', snippet: 'isi panjang', publishedAt: '2026-10-01' },
      { title: 'B', url: 'https://b.test', snippet: 'x'.repeat(1_500), publishedAt: null },
    ])
    expect(readSearchResults({}, 5)).toEqual([])
  })
})

describe('webSearch', () => {
  it('posts the query to /search', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [{ title: 'A', url: 'https://a.test', snippet: 'a' }] }))

    await expect(webSearch('tren kopi', 3)).resolves.toHaveLength(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://router.example/v1/search')
    expect(JSON.parse(String(init?.body))).toEqual({ model: 'ag', query: 'tren kopi', search_type: 'web', max_results: 3 })
  })

  it('gives the page behind a Google redirect once, with a title read from its address', async () => {
    const redirect = (id: string) => `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${id}`
    const results = ['a', 'b', 'mati'].map((id) => ({ title: 'kompas.com', url: redirect(id), snippet: id }))
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.endsWith('/search')) return jsonResponse({ results })
      if (url.endsWith('/mati')) throw new Error('timeout')
      return new Response(null, { status: 302, headers: { location: 'https://kompas.com/food/tren-kopi-susu-2026' } })
    })

    const found = await webSearch('tren kopi', 5)
    expect(found.map(({ title, url }) => ({ title, url }))).toEqual([
      { title: 'Tren kopi susu 2026', url: 'https://kompas.com/food/tren-kopi-susu-2026' },
      { title: 'kompas.com', url: redirect('mati') },
    ])
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ redirect: 'manual' })
  })
})

describe('sourceTitle', () => {
  it('keeps a real title and a name whose address says nothing', () => {
    expect(sourceTitle('Tren kopi 2026', 'https://a.test/x-y-z')).toBe('Tren kopi 2026')
    expect(sourceTitle('a.test', 'https://a.test/')).toBe('a.test')
    expect(sourceTitle('a.test', 'https://a.test/%E0%A4%A')).toBe('a.test')
    expect(sourceTitle('a.test', 'https://a.test/tren-kopi-v60-2026-q9t01-00-g9v5v')).toBe('Tren kopi v60 2026')
    expect(sourceTitle('a.test', 'https://a.test/read/resep-es-kopi-12345678.html')).toBe('Resep es kopi')
  })
})
