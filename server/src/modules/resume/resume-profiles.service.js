import Candidate from '../candidate/candidate.model.js'
import { resumePriority } from '../candidate/candidate-priority.service.js'
import { RESUME_VERSION } from '../brainer/prompts.js'

const nameKey = value => value?.normalize('NFKC').trim().toLowerCase()

function profileFields(person) {
  const { name, experienceYears, workMode, workLocation, fieldWork, sections, overallScore } = person
  return { name, experienceYears, workMode, workLocation, fieldWork,
    resumeProfile: { sections, overallScore }, skills: sections.skills.items,
    priority: resumePriority(overallScore), ratedAt: new Date() }
}

async function refreshProfiles(mail, fileId, people) {
  const source = [mail.accountId, fileId, RESUME_VERSION].join('@')
  const saved = await Candidate.find({ fileId, analysisVersion: RESUME_VERSION,
    sourceKey: { $regex: '^' + mail.accountId + '@' } }).sort({ _id: 1 }).lean()
  if (!people.length || people.length < saved.length) return false

  const remaining = new Set(saved)
  const matches = people.map(person => {
    const profile = saved.find(row => remaining.has(row) && nameKey(person.name) && nameKey(row.name) === nameKey(person.name))
    remaining.delete(profile)
    return profile
  })
  const unmatched = remaining.values()
  const emailIds = [...new Set([String(mail._id), ...saved.flatMap(row => (row.emailIds || []).map(String))])]
  let next = saved.reduce((max, row) => Math.max(max, Number(row.sourceKey.split('#').at(-1)) || 0), 0)
  for (const [index, person] of people.entries()) {
    const previous = matches[index] || unmatched.next().value
    const fields = profileFields(person)
    if (previous) {
      await Candidate.updateOne({ _id: previous._id }, { $set: fields }, { runValidators: true })
      await Candidate.updateOne({ _id: previous._id, departmentSource: { $ne: 'user' } },
        { $set: { departmentId: person.departmentId, departmentSource: 'ai' } })
    } else {
      const sourceKey = source + '#' + ++next
      await Candidate.updateOne({ sourceKey }, { $setOnInsert: { ...fields, fileId, analysisVersion: RESUME_VERSION,
        departmentId: person.departmentId, departmentSource: 'ai', receivedAt: mail.receivedAt, emailIds } },
      { upsert: true, runValidators: true })
    }
  }
  return true
}

export { nameKey, profileFields, refreshProfiles }
