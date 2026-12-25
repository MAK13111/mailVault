const { isFreeModel } = require('./select-model')

function failure(code) {
  return Object.assign(new Error(code), { code })
}

function createOpenRouter(apiKey, fetcher = fetch) {
  async function request(route, body, timeout = 15000) {
    const signal = AbortSignal.timeout(timeout)
    let response
    try {
      response = await fetcher('https://openrouter.ai/api/v1' + route, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + apiKey, ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        signal,
        redirect: 'error',
      })
    } catch {
      throw failure('NETWORK_ERROR')
    }
    if (response.status === 401) throw failure('INVALID_API_KEY')
    if (response.status === 429) throw failure('RATE_LIMITED')
    if (!response.ok) throw failure('PROVIDER_ERROR')
    let result
    try { result = await response.json() }
    catch (error) {
      if (signal.aborted || ['AbortError', 'TimeoutError'].includes(error.name)) throw failure('NETWORK_ERROR')
      throw failure(body ? 'INVALID_OUTPUT' : 'PROVIDER_ERROR')
    }
    const errorCode = result?.error?.code
    if (errorCode === 401) throw failure('INVALID_API_KEY')
    if (errorCode === 429) throw failure('RATE_LIMITED')
    if (result?.error) throw failure('PROVIDER_ERROR')
    return result
  }

  return {
    async models(route) {
      const result = await request(route)
      if (!Array.isArray(result?.data)) throw failure('PROVIDER_ERROR')
      return result.data
    },
    async complete(model, prompt, input, now, timeout) {
      if (!isFreeModel(model, now)) throw failure('NO_FREE_MODEL')
      const result = await request('/chat/completions', {
        model: model.id,
        // Each request starts a fresh conversation with its own input.
        messages: [{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify(input) }],
        response_format: { type: 'json_object' },
        provider: { data_collection: 'allow', require_parameters: true, max_price: { prompt: 0, completion: 0, request: 0 } },
      }, timeout)
      const choice = result?.choices?.[0]
      return {
        rawResponse: typeof choice?.message?.content === 'string' ? choice.message.content : undefined,
        truncated: choice?.finish_reason === 'length' || choice?.finish_reason === 'content_filter',
        providerName: typeof result?.provider === 'string' ? result.provider : undefined,
        inputTokens: Number.isInteger(result?.usage?.prompt_tokens) ? result.usage.prompt_tokens : undefined,
        outputTokens: Number.isInteger(result?.usage?.completion_tokens) ? result.usage.completion_tokens : undefined,
      }
    },
  }
}

module.exports = { createOpenRouter, failure }
