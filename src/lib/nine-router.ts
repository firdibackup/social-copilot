import 'server-only'
import { defaultTextModel, imageChannels, textModel } from './app-settings'
import { env } from './env'
import { describeError } from './errors'
import { GeminiVpsBusy, GeminiVpsError, geminiVpsConfigured, requestGeminiVps } from './gemini-vps'
import { channelOrder, classifyGeminiVps, groupTurn, type ImageChannel, type RouterChannel } from './image-channel-options'
import { channelSkip, recordChannelFailure, recordChannelSuccess } from './image-channel-status'

/** Combos may try several providers in turn before one answers; a thinking model's 5-slide plan took 40–50 s. */
const REQUEST_TIMEOUT_MS = 120_000
/**
 * Thinking models spend their reasoning from this budget too: Claude Sonnet 5 used 3,500–4,700 tokens for a
 * 5-slide plan from a long topic, and at 4,096 it was cut off mid-JSON (finish_reason max_tokens).
 */
const MAX_TOKENS = 16_000

/** OpenAI-style parts. Images go as data URLs: verified with Claude Haiku 4.5 through 9Router on 2026-10-16. */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | ContentPart[]
}

export class RouterApiError extends Error {
  override name = 'RouterApiError'

  constructor(
    message: string,
    /** HTTP status, or 0 when 9Router could not be reached or did not answer in time. */
    readonly status: number,
  ) {
    super(message)
  }
}

/** No image only because Google Gemini VPS was still drawing another one and no other channel could: just wait. */
export class ImageChannelsBusy extends RouterApiError {
  override name = 'ImageChannelsBusy'
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

/** 9Router wraps provider errors as `{ error: { message: "[provider/model] [status]: …" } }`. */
function errorMessage(body: unknown, status: number): string {
  const message = isObject(body) && isObject(body.error) ? body.error.message : undefined
  return typeof message === 'string' && message !== '' ? message : `HTTP ${status}`
}

function readContent(body: unknown): string {
  const choice = isObject(body) && Array.isArray(body.choices) ? body.choices[0] : undefined
  const content = isObject(choice) && isObject(choice.message) ? choice.message.content : undefined
  if (typeof content !== 'string' || content.trim() === '') {
    throw new RouterApiError('Respons 9Router tanpa isi', 200)
  }
  return content
}

/** The key travels only in the header; errors never carry the URL or headers. */
async function post(path: string, body: unknown, timeoutMs: number, accept?: string, outerSignal?: AbortSignal): Promise<Response> {
  const url = `${env('ROUTER_API_BASE_URL').replace(/\/+$/, '')}${path}`
  const headers: Record<string, string> = {
    authorization: `Bearer ${env('ROUTER_API_KEY')}`,
    'content-type': 'application/json',
    ...(accept ? { accept } : {}),
  }
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = outerSignal ? AbortSignal.any([timeout, outerSignal]) : timeout
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal }).catch(
    (error: unknown) => {
      outerSignal?.throwIfAborted()
      const reason = isObject(error) && typeof error.name === 'string' ? error.name : 'unknown'
      throw new RouterApiError(`9Router tidak bisa dihubungi (${reason})`, 0)
    },
  )
}

export interface CompletionMetadata {
  model: string | null
  finishReason: string | null
  promptTokens: number | null
  completionTokens: number | null
}

function completionMetadata(body: unknown): CompletionMetadata {
  const choice = isObject(body) && Array.isArray(body.choices) ? body.choices[0] : null
  const usage = isObject(body) && isObject(body.usage) ? body.usage : null
  return {
    model: isObject(body) && typeof body.model === 'string' ? body.model.slice(0, 200) : null,
    finishReason: isObject(choice) && typeof choice.finish_reason === 'string' ? choice.finish_reason.slice(0, 80) : null,
    promptTokens: typeof usage?.prompt_tokens === 'number' ? usage.prompt_tokens : null,
    completionTokens: typeof usage?.completion_tokens === 'number' ? usage.completion_tokens : null,
  }
}

/** Whether the provider behind 9Router turned the request down because its login there has lapsed. */
export const isLoginLapsed = (error: unknown): boolean =>
  error instanceof RouterApiError && /^\[[^\]]+\] \[401\]|^No active credentials for provider/.test(error.message)

/** Another provider than Claude's, so a lapsed Claude login, which takes ROUTER_MODEL down with it, never stops the app. */
const OTHER_PROVIDER_MODEL = 'cx/gpt-6.3-astra'

/**
 * Asks `model`, or the admin's text model without one. When 9Router can't serve the admin's choice (Claude's login
 * lapsed more than once in December 2026), the server's own ROUTER_MODEL answers instead, and when that login has
 * lapsed too, another provider's model. Not after status 0: then 9Router itself is away, or the answer has already been
 * waited for or partly shown.
 */
async function withTextModel<T>(model: string | undefined, ask: (model: string) => Promise<T>): Promise<T> {
  if (model) return ask(model)
  const chosen = await textModel()
  const instead = async (next: string, error: unknown) => {
    console.error(`[ai] model teks gagal, pakai ${next}:`, describeError(error))
    return ask(next)
  }
  try {
    return await ask(chosen)
  } catch (error) {
    if (!(error instanceof RouterApiError) || error.status === 0) throw error
    let last: unknown = error
    if (chosen !== defaultTextModel()) {
      try {
        return await instead(defaultTextModel(), error)
      } catch (second) {
        last = second
      }
    }
    if (!isLoginLapsed(last)) throw last
    return instead(OTHER_PROVIDER_MODEL, last)
  }
}

/**
 * One chat completion, returning the answer's text. `stream: false` must be explicit: without it 9Router answers with
 * SSE. `model` defaults to the admin's text model (textModel()).
 */
export async function chatCompletion(messages: ChatMessage[], model?: string, signal?: AbortSignal, onMetadata?: (metadata: CompletionMetadata) => void, reasoningEffort?: 'low'): Promise<string> {
  return withTextModel(model, (id) => complete(messages, id, signal, onMetadata, reasoningEffort))
}

async function complete(messages: ChatMessage[], model: string, signal?: AbortSignal, onMetadata?: (metadata: CompletionMetadata) => void, reasoningEffort?: 'low'): Promise<string> {
  const response = await post(
    '/chat/completions',
    { model, messages, stream: false, max_tokens: MAX_TOKENS, ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}) },
    REQUEST_TIMEOUT_MS,
    undefined,
    signal,
  )
  const body: unknown = await response.json().catch(() => null)
  signal?.throwIfAborted()
  if (!response.ok) throw new RouterApiError(errorMessage(body, response.status), response.status)
  onMetadata?.(completionMetadata(body))
  return readContent(body)
}

/** An image takes 30–40 s; a slow provider or a retry by 9Router can take a few minutes. */
const IMAGE_TIMEOUT_MS = 5 * 60_000
export interface ImageRequest {
  prompt: string
  /** `WIDTHxHEIGHT`, e.g. 1088x1360. */
  size: string
  /** Input images as data URLs. 9Router forwards them as `input_image`; with any, the model edits instead of generating. */
  images: string[]
  /** The post the image belongs to: in round robin every image of one post starts at the same channel (groupTurn). */
  group?: string
  /** Any failure of a 9Router channel but a refused prompt goes on to the next one, for a caller that plans its own retries. */
  everyChannel?: boolean
  /** The channel to ask first whatever the admin's order, as long as it is switched on; the others stay behind it. */
  first?: ImageChannel
}

/** The first image of a `{ data: [{ b64_json }] }` payload, or null. */
function imageOf(json: unknown): string | null {
  const first = isObject(json) && Array.isArray(json.data) ? json.data[0] : undefined
  const b64 = isObject(first) ? first.b64_json : undefined
  return typeof b64 === 'string' && b64 !== '' ? b64 : null
}

/**
 * Reads 9Router's image stream: `progress` and `partial_image` events, then `done` with the image or `error` with a
 * message. A stream error is a RouterApiError with status 200: the HTTP request itself went through.
 */
export function readImageStream(text: string): string {
  if (text.trimStart().startsWith('{')) {
    // A plain JSON answer, should 9Router ever ignore the Accept header.
    let json: unknown = null
    try {
      json = JSON.parse(text)
    } catch {
      // Falls through to the error below.
    }
    const image = imageOf(json)
    if (image) return image
    throw new RouterApiError(errorMessage(json, 200), 200)
  }

  for (const block of text.split(/\r?\n\r?\n/)) {
    let event = ''
    let data = ''
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (event !== 'done' && event !== 'error') continue
    let json: unknown = null
    try {
      json = JSON.parse(data)
    } catch {
      // A broken event counts as no image.
    }
    if (event === 'error') {
      const message = isObject(json) && typeof json.message === 'string' ? json.message : ''
      throw new RouterApiError(message || 'Pembuatan gambar gagal', 200)
    }
    const image = imageOf(json)
    if (image) return image
  }
  throw new RouterApiError('Stream gambar selesai tanpa gambar', 200)
}

/** Whether a 9Router model id names an image model; `/models` lists few of them (they are in its dashboard). */
export const isImageModel = (model: string) => /image|dall-?e|imagen/i.test(model)

/** The ratios Gemini image models draw. */
const GEMINI_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']

/**
 * The Gemini ratio closest to a `WIDTHxHEIGHT` size. 9Router turns only a few OpenAI sizes into a Gemini ratio and draws
 * every other size square (1088x1360 came back 1024x1024 on 2026-12-23), while `aspect_ratio` is passed on.
 */
export function geminiAspectRatio(size: string): string | null {
  const match = /^(\d+)x(\d+)$/.exec(size)
  if (!match || Number(match[1]) === 0 || Number(match[2]) === 0) return null
  const wanted = Math.log(Number(match[1]) / Number(match[2]))
  const distance = (ratio: string) => {
    const [w, h] = ratio.split(':').map(Number)
    return Math.abs(Math.log(w / h) - wanted)
  }
  return GEMINI_RATIOS.reduce((best, ratio) => (distance(ratio) < distance(best) ? ratio : best))
}

/**
 * A failure the other image model may not share: the provider's quota, credit or rate limit (Gemini's free tier answered
 * 429 RESOURCE_EXHAUSTED on 2026-12-23), or an answer without an image. These come back within seconds, so trying the
 * other model still fits the worker's 5 minutes per slide; a timeout or a 5xx is left to the slide queue's retries.
 */
export function isQuotaError(error: unknown): boolean {
  if (!(error instanceof RouterApiError) || error.status === 0) return false
  if (error.status === 429 || error.status === 402) return true
  if (/quota|exhaust|usage.?limit|rate.?limit|credit|insufficient|billing/i.test(error.message)) return true
  return error.status === 200 && /^HTTP 200$|tanpa gambar/.test(error.message)
}

/** A rate limit that clears within this long is waited out on the same model instead of moving to the other one. */
const SHORT_LIMIT_MS = 10_000
const SHORT_LIMIT_TRIES = 2

const durationMs = (text: string) =>
  [...text.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])\b/g)].reduce(
    (sum, [, amount, unit]) => sum + Number(amount) * { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 }[unit as 'd' | 'h' | 'm' | 's'],
    0,
  )

/**
 * How long to wait when a 429 is only a per-minute limit, or null when it isn't one. Gemini's free tier refuses a burst
 * of images with RATE_LIMIT_EXCEEDED, `retryDelay` 0.3 s and 9Router's "(reset after 2s)" while its weekly quota is
 * full (2026-12-23); a spent weekly quota says `retryDelay` 604602 s and 9Router "reset after 30m". The longest of the
 * two counts, since 9Router keeps refusing until its own lock ends.
 */
export function shortLimitWait(error: unknown): number | null {
  if (!(error instanceof RouterApiError) || error.status !== 429 || /QUOTA_EXHAUSTED/.test(error.message)) return null
  const waits = [...error.message.matchAll(/reset after ([\d.dhms ]+)|"retryDelay":\s*"([\d.]+s)"/g)].map(([, reset, retry]) =>
    durationMs(reset ?? retry),
  )
  if (waits.length === 0) return null
  const longest = Math.max(...waits)
  return longest <= SHORT_LIMIT_MS ? longest : null
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true })
  })

/** Google's reset time when a 429 says the model's quota is spent (QUOTA_EXHAUSTED), not only busy. */
export function spentQuotaReset(error: unknown): string | null {
  if (!(error instanceof RouterApiError) || error.status !== 429 || !/QUOTA_EXHAUSTED/.test(error.message)) return null
  const reset = Date.parse(/"quotaResetTimeStamp":\s*"([^"]+)"/.exec(error.message)?.[1] ?? '')
  return Number.isNaN(reset) ? null : new Date(reset).toISOString()
}

const spentUntil = new Map<string, string>()

/**
 * Until when this process last heard that the image model's quota is spent, or null; an image it makes later clears
 * it. 9Router's own quota reading for Gemini says 100 % even then, so Admin's card takes this (`router-quota.ts`).
 */
export function imageQuotaSpentUntil(model: string): string | null {
  const until = spentUntil.get(model)
  return until !== undefined && Date.parse(until) > Date.now() ? until : null
}

/** Asks one model, waiting out a short rate limit up to twice; the random extra spreads slides refused together. */
async function requestPatiently(request: ImageRequest, id: string, signal?: AbortSignal): Promise<string> {
  for (let tries = 0; ; tries++) {
    try {
      const image = await requestImage(request, id, signal)
      spentUntil.delete(id)
      return image
    } catch (error) {
      const reset = spentQuotaReset(error)
      if (reset) spentUntil.set(id, reset)
      const wait = shortLimitWait(error)
      if (wait === null || tries >= SHORT_LIMIT_TRIES || signal?.aborted) throw error
      console.warn(`[9router] ${id} dibatasi sebentar (429), dicoba lagi`)
      await sleep(wait + 500 + Math.random() * 1_500, signal)
    }
  }
}

/** Round robin's turn, per process, for an image without a group: each starts one channel further along. */
let turn = 0

/** A 9Router channel out of quota without Google's reset time waits this long, or 9Router's own "reset after …". */
const ROUTER_SKIP_MS = 5 * 60_000

/** Until when a 9Router channel whose quota ran out is left out of the next images. */
export function routerQuotaUntil(error: unknown, now = Date.now()): string {
  const spent = spentQuotaReset(error)
  if (spent) return spent
  const reset = error instanceof RouterApiError ? /reset after ([\d.dhms ]+)/.exec(error.message) : null
  const wait = reset ? durationMs(reset[1]) : 0
  return new Date(now + (wait > 0 ? wait : ROUTER_SKIP_MS)).toISOString()
}

const shortText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

/** Why this process leaves a channel out of the next image (a recent failure or spent quota), or null. */
function skipReason(channel: ImageChannel, model: string): string | null {
  const skip = channelSkip(channel)
  if (skip) return `${skip.kind} sampai ${skip.until}`
  const spent = channel === 'gemini_vps' ? null : imageQuotaSpentUntil(model)
  return spent ? `kuota habis sampai ${spent}` : null
}

type Attempt = { image: string } | { next: unknown }

/** Google Gemini VPS gives way to the next channel on any failure, and the error explains why on the admin page. */
async function askGeminiVps(request: ImageRequest, lastChannel: boolean, signal?: AbortSignal): Promise<Attempt> {
  try {
    const image = await requestGeminiVps(request, geminiAspectRatio(request.size), { signal, lastChannel })
    await recordChannelSuccess('gemini_vps')
    return { image }
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof GeminiVpsBusy) {
      console.warn(`[gambar] ${error.message}, lanjut ke saluran berikutnya`)
      return { next: error }
    }
    const status = error instanceof GeminiVpsError ? error.status : 0
    await recordChannelFailure('gemini_vps', classifyGeminiVps(status, shortText(error)), shortText(error))
    console.warn(`[gambar] Google Gemini VPS gagal (${status}), lanjut ke saluran berikutnya`)
    return { next: error }
  }
}

/** What a service in trouble answers with the status of a refusal: an account or model it can't use, or no picture at all. */
const SERVICE_TROUBLE = /not supported|oauth|authenticat|unauthori[sz]ed|overload|unavailable|time[d ]? ?out|server.?error|internal error|try again/i

/** The model answered and turned this prompt down: asking the same again is no use, while any other error may pass. */
export const isRefusedPrompt = (error: unknown): boolean =>
  error instanceof RouterApiError && (error.status === 200 || error.status === 400) && !isQuotaError(error) && !SERVICE_TROUBLE.test(error.message)

/** A 9Router channel gives way only when its quota is spent; any other error is the slide queue's to retry. */
async function askRouter(channel: RouterChannel, model: string, request: ImageRequest, signal?: AbortSignal): Promise<Attempt> {
  try {
    const image = await requestPatiently(request, model, signal)
    await recordChannelSuccess(channel)
    return { image }
  } catch (error) {
    if (signal?.aborted) throw error
    const quota = isQuotaError(error)
    const status = error instanceof RouterApiError ? error.status : -1
    await recordChannelFailure(
      channel,
      quota ? { kind: 'limit_habis', until: routerQuotaUntil(error) } : { kind: status === 0 ? 'mati' : 'lainnya', until: null },
      shortText(error),
    )
    if (!quota && (!request.everyChannel || isRefusedPrompt(error))) throw error
    console.warn(`[gambar] ${model} ${quota ? 'kuota habis' : `gagal (${status})`}, lanjut ke saluran berikutnya`)
    return { next: error }
  }
}

/**
 * One image as base64 JPEG through the image channels of Admin › Saluran gambar: in their order (prioritas), or each
 * image starting one channel further, the slides of one post at the same one (round robin). A channel that just failed or ran out is left out until it may
 * draw again; when that leaves none, they are all asked anyway. A short rate limit is waited out on the same model.
 * With `model` given (the admin's live test) only that 9Router model is asked, once.
 */
export async function generateImage(request: ImageRequest, model?: string, signal?: AbortSignal): Promise<string> {
  if (model) return requestImage(request, model, signal)
  const config = await imageChannels()
  const channels = channelOrder(config, request.group ? groupTurn(request.group) : turn++).filter((channel) => channel !== 'gemini_vps' || geminiVpsConfigured())
    .sort((one, other) => Number(other === request.first) - Number(one === request.first))
  const modelOf = (channel: ImageChannel) => (channel === 'gemini_vps' ? channel : config.models[channel])
  const open = channels.filter((channel) => {
    const reason = skipReason(channel, modelOf(channel))
    if (reason) console.warn(`[gambar] ${channel} dilewati (${reason})`)
    return reason === null
  })
  let lastError: unknown = null
  let busy = false
  const asked = open.length > 0 ? open : channels
  for (const [index, channel] of asked.entries()) {
    const attempt =
      channel === 'gemini_vps'
        ? await askGeminiVps(request, index === asked.length - 1, signal)
        : await askRouter(channel, modelOf(channel), request, signal)
    if ('image' in attempt) return attempt.image
    lastError = attempt.next
    busy ||= attempt.next instanceof GeminiVpsBusy
  }
  if (busy) throw new ImageChannelsBusy('Google Gemini VPS masih membuat gambar lain', 503)
  // A Gemini VPS failure goes back as a 503, so the slide queue tries the image again later.
  if (lastError instanceof RouterApiError) throw lastError
  throw new RouterApiError(lastError ? `Google Gemini VPS: ${shortText(lastError)}` : 'Tidak ada saluran gambar yang aktif', 503)
}

/** How long until an image channel may be asked again: 0 while one is open, Infinity when none is switched on. */
export async function imageChannelsOpenIn(now = Date.now()): Promise<number> {
  const config = await imageChannels()
  const waits = channelOrder(config, 0).filter((channel) => channel !== 'gemini_vps' || geminiVpsConfigured()).map((channel) => {
    const spent = channel === 'gemini_vps' ? null : imageQuotaSpentUntil(config.models[channel])
    return Math.max(0, ...[channelSkip(channel)?.until, spent].map((until) => (until ? Date.parse(until) - now : 0)))
  })
  return Math.min(Infinity, ...waits)
}

/**
 * SSE is asked for because its progress events keep the connection open through nginx while the image renders. Request
 * bodies above 1 MB get a 413 from that nginx, so input images must stay small.
 */
async function requestImage({ prompt, size, images }: ImageRequest, id: string, signal?: AbortSignal): Promise<string> {
  const ratio = /gemini/i.test(id) ? geminiAspectRatio(size) : null
  const response = await post(
    '/images/generations',
    {
      model: id,
      prompt,
      n: 1,
      size,
      quality: 'auto',
      background: 'auto',
      image_detail: 'high',
      output_format: 'jpeg',
      ...(ratio ? { aspect_ratio: ratio } : {}),
      ...(images.length > 0 ? { images } : {}),
    },
    IMAGE_TIMEOUT_MS,
    'text/event-stream',
    signal,
  )
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    throw new RouterApiError(errorMessage(body, response.status), response.status)
  }
  const text = await response.text().catch(() => {
    signal?.throwIfAborted()
    throw new RouterApiError('Stream gambar dari 9Router terputus', 0)
  })
  signal?.throwIfAborted()
  return readImageStream(text)
}

/** A function the model may call, OpenAI-style. `parameters` is a JSON Schema object. */
export interface ToolSchema {
  type: 'function'
  function: { name: string; description: string; parameters: Json }
}

/** A call the model asked for. `arguments` is a JSON string, as 9Router passes it on (verified 2026-10-21). */
export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface AssistantMessage {
  role: 'assistant'
  content: string | null
  tool_calls?: ToolCall[]
}

export interface ToolResultMessage {
  role: 'tool'
  tool_call_id: string
  content: string
}

/** A turn of a conversation with tools: ChatMessage plus the model's turns and the tools' answers. */
export type ConversationMessage = ChatMessage | AssistantMessage | ToolResultMessage

/** The model's turn: its text, and the calls it wants run before it answers (none once it is done). */
export interface ChatAnswer {
  content: string
  toolCalls: ToolCall[]
}

function readToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((call): ToolCall[] => {
    if (!isObject(call) || typeof call.id !== 'string' || !isObject(call.function)) return []
    const { name, arguments: args } = call.function
    if (typeof name !== 'string' || name === '') return []
    return [{ id: call.id, type: 'function', function: { name, arguments: typeof args === 'string' ? args : '{}' } }]
  })
}

/** Reads a completion that may hold tool calls. Pure, for tests. */
export function readChatAnswer(body: unknown): ChatAnswer {
  const choice = isObject(body) && Array.isArray(body.choices) ? body.choices[0] : undefined
  const message = isObject(choice) && isObject(choice.message) ? choice.message : undefined
  const content = typeof message?.content === 'string' ? message.content : ''
  const toolCalls = readToolCalls(message?.tool_calls)
  if (content.trim() === '' && toolCalls.length === 0) throw new RouterApiError('Respons 9Router tanpa isi', 200)
  return { content, toolCalls }
}

/**
 * Reads a streamed completion (`stream: true`; checked through 9Router on 2026-12-20): text and tool calls arrive in
 * pieces, a call's `arguments` split over many events under one `index`. `onText` gets the text so far, once per
 * chunk of the network. Without a `finish_reason` the stream was cut, and half an answer is never taken for one.
 */
async function readChatStream(body: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<ChatAnswer> {
  const decoder = new TextDecoder()
  const calls: { id?: unknown; function: { name: string; arguments: string } }[] = []
  let content = ''
  let shown = ''
  let finished = false
  let buffer = ''
  const read = (line: string) => {
    if (!line.startsWith('data:')) return
    let event: unknown
    try {
      event = JSON.parse(line.slice(5))
    } catch {
      return // `[DONE]`, or an event that carries nothing for us.
    }
    if (isObject(event) && event.error) {
      const message = errorMessage(event, 200)
      // The HTTP status is already 200 here; the provider's own one is in the message.
      throw new RouterApiError(message, Number(/\[(\d{3})\]/.exec(message)?.[1] ?? 200))
    }
    const choice = isObject(event) && Array.isArray(event.choices) ? event.choices[0] : undefined
    if (!isObject(choice)) return
    if (typeof choice.finish_reason === 'string') finished = true
    const delta = isObject(choice.delta) ? choice.delta : {}
    if (typeof delta.content === 'string') content += delta.content
    for (const piece of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      if (!isObject(piece) || !isObject(piece.function)) continue
      const call = (calls[typeof piece.index === 'number' ? piece.index : 0] ??= { function: { name: '', arguments: '' } })
      if (piece.id) call.id = piece.id
      if (typeof piece.function.name === 'string') call.function.name += piece.function.name
      if (typeof piece.function.arguments === 'string') call.function.arguments += piece.function.arguments
    }
  }
  const reader = body.getReader()
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    buffer += decoder.decode(chunk.value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    lines.forEach(read)
    if (content !== shown) onText((shown = content))
  }
  read(buffer)
  if (!finished) throw new RouterApiError('Stream jawaban dari 9Router terputus', 0)
  return readChatAnswer({
    choices: [{ message: { content, tool_calls: calls.filter(Boolean).map((call) => ({ ...call, function: { ...call.function, arguments: call.function.arguments || '{}' } })) } }],
  })
}

/**
 * One turn of a conversation the model may answer with tool calls (OpenAI `tools`; verified through 9Router with
 * Claude Haiku 4.5 on 2026-10-21: `finish_reason: tool_calls`, then a `role: tool` message gets the final text).
 * With `onText` the answer is streamed and handed over while it is being written.
 */
export async function chatWithTools(
  messages: ConversationMessage[],
  tools: ToolSchema[],
  model?: string,
  signal?: AbortSignal,
  reasoningEffort?: 'low',
  onText?: (text: string) => void,
): Promise<ChatAnswer> {
  return withTextModel(model, (id) => converse(messages, tools, id, signal, reasoningEffort, onText))
}

async function converse(
  messages: ConversationMessage[],
  tools: ToolSchema[],
  model: string,
  signal?: AbortSignal,
  reasoningEffort?: 'low',
  onText?: (text: string) => void,
): Promise<ChatAnswer> {
  const response = await post(
    '/chat/completions',
    {
      model,
      messages,
      ...(tools.length > 0 ? { tools } : {}),
      stream: onText !== undefined,
      max_tokens: MAX_TOKENS,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    },
    REQUEST_TIMEOUT_MS,
    onText && 'text/event-stream',
    signal,
  )
  if (onText && response.ok && response.body && response.headers.get('content-type')?.includes('event-stream')) {
    return readChatStream(response.body, onText).catch((error: unknown) => {
      if (error instanceof RouterApiError) throw error
      signal?.throwIfAborted()
      throw new RouterApiError('Stream jawaban dari 9Router terputus', 0)
    })
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new RouterApiError(errorMessage(body, response.status), response.status)
  return readChatAnswer(body)
}

/** Grounded search took about 7 s for three results. */
const SEARCH_TIMEOUT_MS = 45_000
/** Each result's text is cut here, so a few results stay well under nginx's 1 MB once sent back to the model. */
const SEARCH_CONTENT_LENGTH = 1_500

export interface SearchResult {
  title: string
  url: string
  snippet: string
  publishedAt: string | null
}

/** Reads `{ results: [{ title, url, snippet, content, published_at }] }`. Pure, for tests. */
export function readSearchResults(body: unknown, max: number): SearchResult[] {
  const results = isObject(body) && Array.isArray(body.results) ? body.results : []
  return results
    .flatMap((item): SearchResult[] => {
      if (!isObject(item)) return []
      const title = typeof item.title === 'string' ? item.title.trim() : ''
      const givenUrl = typeof item.url === 'string' ? item.url : ''
      let url = ''
      try {
        const parsed = new URL(givenUrl)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') url = givenUrl
      } catch {
        // Search results are untrusted; malformed and non-web links never become clickable cards.
      }
      const text = typeof item.content === 'string' && item.content.trim() ? item.content : item.snippet
      const snippet = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, SEARCH_CONTENT_LENGTH) : ''
      if ((!title && !snippet) || !url) return []
      return [{ title, url, snippet, publishedAt: typeof item.published_at === 'string' ? item.published_at : null }]
    })
    .slice(0, max)
}

const isGoogleRedirect = (url: string) => url.startsWith('https://vertexaisearch.cloud.google.com/grounding-api-redirect/')
const REDIRECT_TIMEOUT_MS = 3_000

/** The page behind Google's redirect link, read from its `Location` without opening the page; the link itself when that fails. */
async function pageUrl(url: string): Promise<string> {
  if (!isGoogleRedirect(url)) return url
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(REDIRECT_TIMEOUT_MS) })
    await response.body?.cancel()
    const target = new URL(response.headers.get('location') ?? '')
    return target.protocol === 'https:' || target.protocol === 'http:' ? target.href : url
  } catch {
    return url
  }
}

/** A title the owner can read: the provider often gives the site's name only, then the address says what the page is. */
export function sourceTitle(title: string, url: string): string {
  if (!/^[\w-]+(\.[\w-]+)+$/.test(title)) return title
  let slug = ''
  try {
    slug = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '')
  } catch {
    return title
  }
  const words = slug.replace(/\.[a-z]+$/i, '').split(/[-_+\s]+/).filter((word) => word && !/\d{5,}/.test(word))
  // Some sites end the address with a code ("q9t01-00-g9v5v"); "v60" and "2026" are words.
  const code = words.findIndex((word) => word.length > 4 && /\d/.test(word) && /[a-z]/i.test(word))
  if (code >= 0) words.length = code
  if (words.length < 3) return title
  const name = words.join(' ')
  return name[0].toUpperCase() + name.slice(1)
}

/** A web search through 9Router (`POST /search`, the `ag` provider; verified 2026-10-21). */
export async function webSearch(query: string, maxResults: number, signal?: AbortSignal): Promise<SearchResult[]> {
  const response = await post(
    '/search',
    { model: 'ag', query, search_type: 'web', max_results: maxResults },
    SEARCH_TIMEOUT_MS,
    undefined,
    signal,
  )
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new RouterApiError(errorMessage(body, response.status), response.status)
  const results = await Promise.all(readSearchResults(body, maxResults).map(async (result) => {
    const url = await pageUrl(result.url)
    return { ...result, url, title: sourceTitle(result.title, url) }
  }))
  return results.filter((result, index) => results.findIndex((other) => other.url === result.url) === index)
}

const LIST_TIMEOUT_MS = 15_000

/** The chat models 9Router offers (`GET /models`). Image models are not listed there; the 9Router dashboard has them. */
export async function listModels(): Promise<string[]> {
  const url = `${env('ROUTER_API_BASE_URL').replace(/\/+$/, '')}/models`
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${env('ROUTER_API_KEY')}` },
    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
  }).catch(() => {
    throw new RouterApiError('9Router tidak bisa dihubungi', 0)
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new RouterApiError(errorMessage(body, response.status), response.status)
  const data = isObject(body) && Array.isArray(body.data) ? body.data : []
  const ids = data.map((model) => (isObject(model) && typeof model.id === 'string' ? model.id : '')).filter(Boolean)
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
}
