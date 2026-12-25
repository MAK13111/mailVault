import Candidate from './candidate.model.js'

const worthALookMinimum = 50

function resumePriority(score) {
  if (score >= 70) return 'view_first'
  return score >= worthALookMinimum ? 'worth_a_look' : 'low'
}

function refreshLowResumePriorities() {
  return Candidate.updateMany({
    priority: 'worth_a_look',
    'resumeProfile.overallScore': { $lt: worthALookMinimum },
  }, { $set: { priority: 'low' } })
}
export { resumePriority, refreshLowResumePriorities }
