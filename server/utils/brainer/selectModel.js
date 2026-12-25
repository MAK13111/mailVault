function zero(value) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim())) && Number(value) === 0
}

function isFreeModel(row, now) {
  const pricing = row?.pricing
  const architecture = row?.architecture
  const expiration = row?.expiration_date
  return typeof row?.id === 'string' && row.id.endsWith(':free') &&
    zero(pricing?.prompt) && zero(pricing?.completion) &&
    Object.values(pricing).every(zero) &&
    Array.isArray(architecture?.input_modalities) && architecture.input_modalities.includes('text') &&
    Array.isArray(architecture?.output_modalities) && architecture.output_modalities.includes('text') &&
    Array.isArray(row.supported_parameters) && row.supported_parameters.includes('response_format') &&
    Number.isFinite(row.context_length) && row.context_length >= 8000 &&
    (expiration == null || Date.parse(expiration) > now)
}

function score(row) {
  const value = row?.benchmarks?.artificial_analysis?.intelligence_index
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

async function selectModels(router, now) {
  const models = (await router.models('/models/user')).filter(row => isFreeModel(row, now))
  let scores = new Map()
  if (models.some(row => score(row) == null)) {
    try {
      scores = new Map((await router.models('/models')).map(row => [row.id, score(row)]))
    } catch {
      // Benchmark availability cannot add or remove eligible models.
    }
  }
  return [...new Map(models.map(row => [row.id, row])).values()].sort((a, b) => {
    const aScore = score(a) ?? scores.get(a.id) ?? -Infinity
    const bScore = score(b) ?? scores.get(b.id) ?? -Infinity
    return aScore === bScore ? a.id.localeCompare(b.id) : bScore - aScore
  })
}

module.exports = { isFreeModel, selectModels }
