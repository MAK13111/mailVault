function isResume(text) {
  if (typeof text !== 'string' || text.trim().length < 120) return false
  const header = text.trimStart().slice(0, 120)
  if (/^(?:tax invoice|invoice|purchase order|quotation|job description|job vacancy|offer letter)\b/i.test(header)) return false
  const evidence = [
    /\b(?:professional|work|practical|employment|relevant)\s+experience\b|\b(?:employment history|career history|internship)\b/i,
    /\b(?:education|academic qualifications|academic background)\b/i,
    /\b(?:technical skills|core competencies|key skills|skill set|skills)\b/i,
    /\b(?:personal projects|academic projects|selected projects|projects)\b/i,
  ]
  const count = evidence.filter(pattern => pattern.test(text)).length
  return (/\b(?:curriculum vitae|resume|résumé)\b/i.test(text) && count >= 1) || count >= 3
}

module.exports = { isResume }
