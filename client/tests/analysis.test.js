import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addSkill,
  aiStatusInfo,
  breakdownTextClass,
  candidatesPath,
  categoryPath,
  categoryTrendStep,
  categoryTrendValues,
  confidenceTier,
  departmentCountsMap,
  formatConfidence,
  formatResumeScore,
  parseSkillsInput,
  priorityTextClass,
  priorityTone,
  splitSkills,
  usageBarColor,
} from '../src/analysisData.js'

test('category and candidate query builders omit defaults and trim search', () => {
  assert.equal(categoryPath({}), '/categorized?page=1')
  assert.equal(
    categoryPath({ category: 'resume', needsReview: true, query: ' A+B ', page: 2 }),
    '/categorized?page=2&category=resume&needsReview=true&q=A%2BB'
  )
  assert.equal(candidatesPath({}), '/candidates?page=1&sort=rating')
  assert.equal(candidatesPath({ from: '2026-10-01', to: '2026-11-30' }), '/candidates?page=1&sort=rating&from=2026-10-01&to=2026-11-30')
  assert.equal(candidatesPath({ skill: ' C++ ', minScore: '70' }), '/candidates?page=1&sort=rating&skill=C%2B%2B&minScore=70')
  assert.equal(
    candidatesPath({ department: 'unassigned', priority: 'view_first', workMode: 'onsite', sort: 'recent', page: 3 }),
    '/candidates?page=3&sort=recent&department=unassigned&priority=view_first&workMode=onsite'
  )
})

test('formatting helpers handle missing numbers and split skills at 5', () => {
  assert.equal(formatConfidence(0.962), '0.96')
  assert.equal(formatConfidence(null), '\u2014')
  assert.equal(formatResumeScore(88), '88 / 100')
  assert.equal(formatResumeScore(101), null)
  assert.deepEqual(splitSkills(['PLC', 'ROS', 'SCADA', 'Python', 'Arduino', 'C++', 'Linux']), {
    visible: ['PLC', 'ROS', 'SCADA', 'Python', 'Arduino'],
    overflow: 2,
  })
  assert.deepEqual(splitSkills(['React', 'Node.js']), { visible: ['React', 'Node.js'], overflow: 0 })
})

test('skill parsing and addition deduplicate case-insensitively', () => {
  assert.deepEqual(parseSkillsInput(' PLC, ros, plc , , SCADA '), ['PLC', 'ros', 'SCADA'])
  assert.deepEqual(addSkill(['PLC', 'ROS'], 'plc'), ['PLC', 'ROS'])
  assert.deepEqual(addSkill(['PLC', 'ROS'], ' Arduino '), ['PLC', 'ROS', 'Arduino'])
  assert.deepEqual(addSkill(['PLC', 'ROS'], ' plc, Arduino , , SCADA, arduino '), ['PLC', 'ROS', 'Arduino', 'SCADA'])
})

test('aiStatusInfo maps pause reasons clearly', () => {
  assert.equal(aiStatusInfo({ enabled: false, pauseReason: 'AI_DISABLED' }).label, 'Brainer off')
  assert.equal(aiStatusInfo({ enabled: true, pauseReason: null }).label, 'Brainer active')
  assert.equal(aiStatusInfo({ enabled: true, pauseReason: 'DAILY_LIMIT' }).label, 'Daily limit reached')
  assert.equal(aiStatusInfo({ enabled: true, pauseReason: 'INVALID_API_KEY' }).tone, 'error')
  assert.equal(aiStatusInfo({ enabled: true, pauseReason: 'NO_FREE_MODEL' }).tone, 'error')
  assert.equal(aiStatusInfo({ enabled: true, pauseReason: 'BACKLOG_APPROVAL_REQUIRED' }).label, 'Approval required')
})

test('category trend helpers use resume and others and map department counts', () => {
  const days = [
    { date: '2026-12-23', resume: 4, others: 10 },
    { date: '2026-12-24', resume: 0, others: 0 },
  ]
  assert.deepEqual(categoryTrendValues(days[0]), { resume: 4, others: 10 })
  assert.equal(categoryTrendStep(days), 4)
  assert.equal(categoryTrendStep([]), 1)
  const map = departmentCountsMap([{ departmentId: 'd1', name: 'Robotics', count: 5 }, { departmentId: null, name: null, count: 2 }])
  assert.equal(map.get('d1'), 5)
  assert.equal(map.get('unassigned'), 2)
})

test('semantic color helpers map green, yellow and red consistently', () => {
  assert.equal(priorityTone('view_first'), 'online')
  assert.equal(priorityTone('worth_a_look'), 'offline')
  assert.equal(priorityTone('low'), 'error')
  assert.equal(priorityTone('not_rated'), 'checking')
  assert.equal(priorityTextClass('view_first'), 'text-(--success)')
  assert.equal(priorityTextClass('worth_a_look'), 'text-(--warning)')
  assert.equal(priorityTextClass('low'), 'text-(--error)')
  assert.equal(confidenceTier(0.85).pill, 'online')
  assert.equal(confidenceTier(0.6).pill, 'offline')
  assert.equal(confidenceTier(0.4).pill, 'error')
  assert.equal(breakdownTextClass(4, 5), 'text-(--success)')
  assert.equal(breakdownTextClass(50, 100), 'text-(--warning)')
  assert.equal(breakdownTextClass(49, 100), 'text-(--error)')
  assert.equal(breakdownTextClass(1, 5), 'text-(--error)')
  assert.equal(usageBarColor(25), 'var(--success)')
  assert.equal(usageBarColor(75), 'var(--warning)')
  assert.equal(usageBarColor(95), 'var(--error)')
  assert.equal(usageBarColor(10, true), 'var(--error)')
})
