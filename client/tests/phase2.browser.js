import assert from 'node:assert/strict'

import { browserHeaders } from './browser-headers.js'

export async function checkPhase2(page, url) {
  const headers = browserHeaders(url)
  const respond = (route, json, status = 200) => route.fulfill({ headers, json, status })
  await page.setViewportSize({ width: 1280, height: 1024 })
  const calls = []

  let departments = [
    { id: 'd_rob', name: 'Robotics & Automation', description: 'Priority rule #1', requiredSkills: ['PLC', 'SCADA', 'ROS', 'Arduino'], isActive: true },
    { id: 'd_sw', name: 'Software Developer', description: 'Beyond MERN', requiredSkills: ['Python', 'SQL', 'Git', 'APIs'], isActive: true },
    { id: 'd_mern', name: 'Full Stack MERN', description: 'Only MERN skills', requiredSkills: ['MongoDB', 'Express', 'React', 'Node.js'], isActive: true },
  ]

  let categorized = [
    {
      id: 'm1', subject: 'Robotics Engineer CV', fromName: 'A. Sharma', fromEmail: 'a@example.com',
      receivedAt: '2026-12-24T03:10:00Z', folder: 'INBOX',
      analysis: { category: 'resume', status: 'done', categorySource: 'ai', confidence: 0.96, needsReview: false, reason: 'CV attached' },
    },
    {
      id: 'm2', subject: 'Signed Joining Letter', fromName: 'R. Kulkarni', fromEmail: 'r@example.com',
      receivedAt: '2026-12-23T13:45:00Z', folder: 'INBOX',
      analysis: { category: 'others', status: 'done', categorySource: 'ai', confidence: 0.64, needsReview: true, reason: 'Partially scanned' },
    },
    {
      id: 'm3', subject: 'Weekly Cloud Digest', fromName: 'Billing', fromEmail: 'billing@example.com',
      receivedAt: '2026-12-22T03:35:00Z', folder: 'INBOX',
      analysis: { category: 'others', status: 'done', categorySource: 'rule', confidence: 1, needsReview: false, reason: 'Bulk header' },
    },
  ]

  let candidates = [
    {
      id: 'c1', emailIds: ['m1'], fileId: 'file_' + 'a'.repeat(64), name: 'A. Sharma',
      candidateEmail: 'a@example.com', phone: '+91 9876543210',
      skills: ['PLC', 'ROS', 'SCADA', 'Python', 'Arduino', 'C++', 'Linux'],
      experienceYears: 1.5, projectRelevance: 2,
      departmentId: 'd_rob', department: { id: 'd_rob', name: 'Robotics & Automation', isActive: true },
      departmentSource: 'ai', departmentReason: 'Strongest projects in ROS and PLC.',
      workMode: 'onsite', fieldWork: 'yes', rating: 8.8,
      resumeProfile: { overallScore: 88, sections: {
        experience: { score: 90, items: ['Commissioned PLC equipment'], reason: 'Hands-on controls work.' },
        projects: { score: 91, items: ['Controls retrofit'], reason: 'Relevant project.' },
        skills: { score: 90, items: ['PLC', 'ROS', 'SCADA', 'Python', 'Arduino', 'C++', 'Linux'], reason: 'Documented controls skills.' },
        industryRelevance: { score: 85, items: ['Industrial automation'], reason: 'Fits the industry.' },
        strengths: { score: 75, items: ['Troubleshooting'], reason: 'Examples in the resume.' },
      } },
      priority: 'view_first', isUnreadable: false, isViewed: false, receivedAt: '2026-12-24T03:10:00Z',
    },
    {
      id: 'c2', emailIds: ['m4'], fileId: null, name: 'S. BodyOnly',
      skills: ['React', 'Node.js'], experienceYears: 0.5, projectRelevance: 1,
      departmentId: 'd_mern', department: { id: 'd_mern', name: 'Full Stack MERN', isActive: true },
      departmentSource: 'ai', departmentReason: 'Only MERN skills.',
      workMode: 'not_stated', fieldWork: 'not_stated', rating: 4.5,
      resumeProfile: { overallScore: 45, sections: {} },
      priority: 'low', isUnreadable: false, isViewed: true, receivedAt: '2026-12-22T03:10:00Z',
    },
  ]

  let aiFailed = 2
  let aiEnabled = true
  let scoreRun
  let resumeCounts = { total: 25, scored: 7, pending: 16, failed: 2 }
  const scoreDates = { from: '2026-10-31T18:30:00Z', until: '2026-12-31T18:30:00Z' }
  const statsPayload = () => ({
    accountEmail: 'archive@example.org', savedMails: 10, folderCounts: { all: 10, inbox: 8, sent: 2 },
    uniqueFiles: 4, records: 5, duplicates: 1, extracted: 3,
    extraction: { direct: 2, ocr: 1, queued: 0, failed: 1 },
    perDay: Array.from({ length: 7 }, (_, i) => ({ date: '2026-12-' + (18 + i), mails: i, files: i % 3 })),
    failedItems: 1,
    needsAttention: [{
      type: 'extraction', emailId: 'm1', attachmentId: 'att1', originalName: 'Scan.pdf',
      storagePath: 'Storage/file_1/file.pdf', reason: 'OCR failed', retry: { path: '/api/attachments/att1/retry', body: null },
    }],
    analysis: {
      categoryCounts: { resume: 1, others: 2 },
      perDay: Array.from({ length: 7 }, (_, i) => ({
        date: '2026-12-' + (18 + i), resume: i % 2, others: i === 6 ? 2 : 1,
      })),
      byDepartment: [
        { departmentId: 'd_rob', name: 'Robotics & Automation', count: 1 },
        { departmentId: 'd_mern', name: 'Full Stack MERN', count: 1 },
      ],
      priorityCounts: { view_first: candidates.filter(c => c.priority === 'view_first').length, worth_a_look: 0, low: 1, not_rated: 0 },
      unviewedViewFirst: candidates.filter(c => c.priority === 'view_first' && !c.isViewed).length,
      needsReview: categorized.filter(m => m.analysis.needsReview).length,
      failed: aiFailed,
      ai: { enabled: aiEnabled, pending: 1, done: 2, failed: aiFailed, usedToday: 44, dailyLimit: 1000, pauseReason: aiEnabled ? null : 'AI_DISABLED', ...(scoreRun && { scoreRun }) },
    },
  })

  await page.route('**/api/status', route => respond(route, { connectionStatus: 'connected' }))
  await page.route('**/api/stats', route => respond(route, statsPayload()))
  await page.route('**/api/ai/score-resumes', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (route.request().method() === 'GET') {
      return respond(route, { job: scoreRun ?? null, active: Boolean(scoreRun && !scoreRun.completedAt), ...scoreDates, ...resumeCounts })
    }
    assert.equal(route.request().method(), 'POST')
    calls.push(['POST', '/api/ai/score-resumes'])
    scoreRun = { ...scoreDates, startedAt: '2026-12-25T12:00:00Z' }
    return respond(route, scoreRun, 202)
  })
  await page.route('**/api/ai/retry', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    calls.push(['POST', '/api/ai/retry'])
    aiFailed = 0
    return respond(route, { retried: 2 }, 202)
  })
  await page.route('**/api/categorized**', route => {
    const u = new URL(route.request().url())
    let items = [...categorized]
    if (u.searchParams.get('category')) items = items.filter(i => i.analysis.category === u.searchParams.get('category'))
    if (u.searchParams.get('needsReview') === 'true') items = items.filter(i => i.analysis.needsReview)
    if (u.searchParams.get('q')) {
      const q = u.searchParams.get('q').toLowerCase()
      items = items.filter(i => i.subject.toLowerCase().includes(q) || i.fromEmail.toLowerCase().includes(q))
    }
    return respond(route, { page: 1, total: items.length, items })
  })
  await page.route('**/api/emails/*/category', route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const id = new URL(req.url()).pathname.split('/')[3]
    const body = JSON.parse(req.postData())
    calls.push(['PATCH', '/api/emails/' + id + '/category', body.category])
    const mail = categorized.find(m => m.id === id)
    mail.analysis = { ...mail.analysis, category: body.category, categorySource: 'user', needsReview: false, confidence: null, status: body.category === 'resume' ? 'pending' : 'done' }
    return respond(route, { emailId: id, ...mail.analysis })
  })
  const resumeMail = {
    id: 'm1', subject: 'Robotics Engineer CV', fromName: 'A. Sharma', fromEmail: 'a@example.com',
    toEmails: ['hr@example.com'], receivedAt: '2026-12-24T03:10:00Z', folder: 'INBOX',
    messageId: '<cv-1@example.com>', processingStatus: 'done', uidValidity: '1', uid: 10,
    bodyText: 'Attached CV for the robotics role.',
    attachments: [{ id: 'att_cv', fileId: 'file_' + 'a'.repeat(64), originalName: 'cv.pdf', downloadStatus: 'done', extractionStatus: 'extracted' }],
  }
  await page.route('**/api/emails/m1', route => respond(route, resumeMail))
  await page.route('**/api/emails/m3', route => respond(route, {
    id: 'm3', subject: 'Weekly Cloud Digest', fromName: 'Billing', fromEmail: 'billing@example.com',
    receivedAt: '2026-12-22T03:35:00Z', folder: 'INBOX', messageId: '<digest-3@example.com>',
    bodyText: 'Your weekly digest has no attachment.', attachments: [],
  }))
  const bodyOnlyMail = {
    id: 'm4', subject: 'MERN Developer Application', bodyText: 'My resume is in this email body.',
    fromEmail: 'applicant@example.com', folder: 'INBOX', receivedAt: '2026-12-22T03:10:00Z',
    processingStatus: 'done', uidValidity: '1', uid: 13,
    attachments: [],
  }
  await page.route('**/api/emails/m4', route => respond(route, bodyOnlyMail))
  await page.route('**/api/attachments/att_cv', route => respond(route, {
    id: 'att_cv', emailId: 'm1', fileId: 'file_' + 'a'.repeat(64), originalName: 'cv.pdf', extension: 'pdf',
    downloadStatus: 'done', extractionStatus: 'extracted', text: 'PLC ROS SCADA', method: 'pdf_text',
    sha256: 'a'.repeat(64), storagePath: 'Storage/file_' + 'a'.repeat(64) + '/file.pdf', mailCount: 1,
  }))
  await page.route('**/api/departments**', route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const pathname = new URL(req.url()).pathname
    if (req.method() === 'GET') return respond(route, { items: departments })
    const body = JSON.parse(req.postData())
    if (req.method() === 'POST') {
      if (departments.some(d => d.name.toLowerCase() === body.name.toLowerCase())) {
        return respond(route, { error: { code: 'DEPARTMENT_EXISTS', message: 'A department with that name already exists' } }, 409)
      }
      const created = { id: 'd_new', isActive: true, description: '', ...body }
      departments = [...departments, created]
      calls.push(['POST', '/api/departments', created.name])
      return respond(route, created, 201)
    }
    if (req.method() === 'PATCH') {
      const id = pathname.split('/')[3]
      const target = departments.find(d => d.id === id)
      Object.assign(target, body)
      calls.push(['PATCH', pathname, body])
      return respond(route, target)
    }
  })
  await page.route('**/api/candidates**', route => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const u = new URL(req.url())
    if (req.method() === 'PATCH') {
      const id = u.pathname.split('/')[3]
      const body = JSON.parse(req.postData())
      const cand = candidates.find(c => c.id === id)
      if (Object.hasOwn(body, 'isViewed')) cand.isViewed = body.isViewed
      if (Object.hasOwn(body, 'departmentId')) {
        const dept = departments.find(d => d.id === body.departmentId) || null
        cand.departmentId = dept?.id || null
        cand.department = dept ? { id: dept.id, name: dept.name, isActive: dept.isActive } : null
        cand.departmentSource = 'user'
      }
      calls.push(['PATCH', u.pathname, body])
      return respond(route, cand)
    }
    if (u.pathname.endsWith('/rank')) {
      const { role } = req.postDataJSON()
      calls.push(['POST', u.pathname, role])
      if (role === 'Unavailable fixture') {
        return respond(route, { error: { code: 'AI_PAUSED', message: 'Temporarily unavailable' } }, 503)
      }
      return respond(route, { ranking: role === 'No match fixture' ? [] :
        [{ id: 'c1', name: 'A. Sharma', score: 93, reason: 'Documented PLC commissioning experience.' }] })
    }
    let items = [...candidates]
    const from = u.searchParams.get('from')
    const to = u.searchParams.get('to')
    if (from) items = items.filter(c => c.receivedAt.slice(0, 10) >= from)
    if (to) items = items.filter(c => c.receivedAt.slice(0, 10) <= to)
    const skill = u.searchParams.get('skill')?.toLowerCase()
    if (skill) items = items.filter(c => c.skills.some(value => value.toLowerCase().includes(skill)))
    const minScore = u.searchParams.get('minScore')
    if (minScore) items = items.filter(c => c.resumeProfile.overallScore >= Number(minScore))
    if (u.searchParams.get('department')) items = items.filter(c => (c.departmentId || 'unassigned') === u.searchParams.get('department'))
    if (u.searchParams.get('priority')) items = items.filter(c => c.priority === u.searchParams.get('priority'))
    if (u.searchParams.get('workMode')) items = items.filter(c => c.workMode === u.searchParams.get('workMode'))
    return respond(route, { page: 1, total: items.length, items })
  })

  // 1. Dashboard Phase 2 widgets
  await page.goto(url)
  await page.getByText('7-day category trend', { exact: true }).waitFor()
  await page.getByText('Mails per category', { exact: true }).waitFor()
  await page.getByText('Resumes per department', { exact: true }).waitFor()
  await page.getByText('Candidate priority split', { exact: true }).waitFor()
  assert.equal(await page.getByRole('progressbar').count(), 0)

  // 2. Categories page: Open mail with attachment -> 3-col Viewer; Open mail without attachment -> centered mail; override
  await page.locator('nav a[href="/categories"]').click()
  await page.getByRole('heading', { name: 'AI mail categories', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Open mail' }).click()
  await page.getByRole('heading', { name: 'Attachments & side-by-side viewer', exact: true }).waitFor()
  await page.getByText('Attached CV for the robotics role.', { exact: true }).waitFor()
  await page.locator('nav a[href="/categories"]').click()
  await page.getByRole('button', { name: 'Weekly Cloud Digest', exact: true }).click()
  await page.getByRole('button', { name: 'Open mail' }).click()
  await page.getByRole('heading', { name: 'Email viewer', exact: true }).waitFor()
  await page.getByText('No attachment was included with this email.', { exact: true }).waitFor()
  await page.getByText('Your weekly digest has no attachment.', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Back to categories' }).click()
  await page.getByText('0.64 \u00b7 review', { exact: true }).waitFor()
  await page.getByRole('button', { name: /Needs review/ }).click()
  await page.getByRole('button', { name: 'Signed Joining Letter', exact: true }).waitFor()
  assert.equal(await page.locator('tbody tr').count(), 1)
  await page.locator('#override-category').selectOption('resume')
  await page.getByRole('button', { name: 'Save category' }).click()
  await page.getByText('Saved as resume.', { exact: true }).waitFor()
  assert.ok(calls.some(c => c[0] === 'PATCH' && c[1] === '/api/emails/m2/category' && c[2] === 'resume'))

  // 3. Resumes page: +2 skills chip, mark viewed, department override, body preview, open resume
  await page.locator('nav a[href="/resumes"]').click()
  await page.getByRole('heading', { name: 'Resumes & candidate ranking', exact: true }).waitFor()
  await page.getByText('Brainer active', { exact: true }).waitFor()
  await page.getByRole('progressbar', { name: 'Daily AI request usage' }).waitFor()
  await page.getByText('Used today: 44 / 1,000 free requests', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Retry failed AI' }).click()
  await page.getByText('Queued 2 failed mails for retry.', { exact: true }).waitFor()
  assert.ok(calls.some(c => c[0] === 'POST' && c[1] === '/api/ai/retry'))
  const candidateLink = name => page.getByRole('link', { name: name + ' (opens mail in a new tab)', exact: true })
  const context = page.context()
  const popupRoutes = [
    ['**/api/auth/status', route => respond(route, { accountExists: true, user: { email: 'owner@example.test' } })],
    ['**/api/status', route => respond(route, { connectionStatus: 'connected' })],
    ['**/api/emails/m1', route => respond(route, resumeMail)],
    ['**/api/emails/m4', route => respond(route, bodyOnlyMail)],
  ]
  for (const [pattern, handler] of popupRoutes) await context.route(pattern, handler)

  async function openMailTab(trigger, mail, reload = false) {
    const opened = context.waitForEvent('page')
    await trigger.click()
    const tab = await opened
    try {
      await tab.getByText(mail.bodyText, { exact: true }).waitFor()
      assert.equal(new URL(tab.url()).pathname, '/')
      assert.equal(new URL(tab.url()).searchParams.get('mail'), mail.id)
      assert.equal(new URL(page.url()).pathname, '/resumes')
      if (reload) {
        await tab.reload()
        await tab.getByText(mail.bodyText, { exact: true }).waitFor()
      }
    } finally {
      await tab.close()
    }
  }

  const candidateRow = page.getByRole('row', { name: /A. Sharma/ })
  await candidateRow.getByText('+4', { exact: true }).waitFor()
  assert.equal(await candidateRow.locator('.skill-chip:not(.skill-chip-more)').count(), 3)
  await openMailTab(candidateRow.getByText('Robotics & Automation', { exact: true }), resumeMail, true)
  await page.getByRole('button', { name: 'Worth a look (50-69)', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Low (1-49)', exact: true }).waitFor()
  await page.getByLabel('Received from').fill('2026-12-22')
  await page.getByLabel('Received to').fill('2026-12-22')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await candidateLink('A. Sharma').waitFor({ state: 'hidden' })
  await candidateLink('S. BodyOnly').waitFor()
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await candidateLink('A. Sharma').waitFor()
  await page.getByText(/7 of 25 resumes scored · 16 remaining · 2 failed/).waitFor()
  await page.getByRole('button', { name: 'Score resumes from the past 2 months' }).click()
  await page.getByText('Resume scoring in progress', { exact: true }).waitFor()
  const scoringProgress = page.getByRole('progressbar', { name: 'Resume scoring progress' })
  assert.equal(await scoringProgress.getAttribute('value'), '7')
  assert.equal(await scoringProgress.getAttribute('max'), '25')
  assert.ok(calls.some(call => call.join('|') === 'POST|/api/ai/score-resumes'))
  scoreRun.completedAt = '2026-12-25T12:01:00Z'
  resumeCounts = { total: 25, scored: 23, pending: 0, failed: 2 }
  await page.getByText('Resume scoring complete', { exact: true }).waitFor({ timeout: 10000 })
  await page.getByText(/23 of 25 resumes scored · 0 remaining · 2 failed/).waitFor()
  await page.locator('nav a[href="/"]').click()
  await page.getByText('7-day category trend', { exact: true }).waitFor()
  assert.equal(await page.getByRole('progressbar').count(), 0)
  await page.locator('nav a[href="/resumes"]').click()
  await candidateLink('A. Sharma').waitFor()
  const inspector = page.getByRole('complementary', { name: 'Candidate details' })
  await inspector.getByText('88 / 100', { exact: true }).waitFor()
  await inspector.getByText('Practical experience', { exact: true }).click()
  await inspector.getByText('Commissioned PLC equipment', { exact: true }).waitFor()
  const breakdown = inspector.getByRole('region', { name: 'Resume score breakdown' })
  await breakdown.getByText('Skills', { exact: true }).click()
  const skills = breakdown.locator('details').filter({ has: page.getByText('Skills', { exact: true }) })
  await skills.getByRole('listitem').last().waitFor()
  assert.deepEqual(await skills.getByRole('listitem').allTextContents(),
    ['PLC', 'ROS', 'SCADA', 'Python', 'Arduino', 'C++', 'Linux'])
  await page.getByRole('searchbox', { name: 'Skill', exact: true }).fill('PLC')
  await page.getByRole('spinbutton', { name: 'Minimum resume score' }).fill('80')
  await page.getByRole('spinbutton', { name: 'Minimum resume score' }).press('Enter')
  await candidateLink('S. BodyOnly').waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await candidateLink('S. BodyOnly').waitFor()

  await page.getByText('Rank candidates for a role', { exact: true }).click()
  const role = page.getByLabel('Role requirements')
  await role.fill('PLC commissioning')
  await role.press('Enter')
  await page.getByText('Role fit 93 / 100', { exact: true }).waitFor()
  await page.getByText('Documented PLC commissioning experience.', { exact: true }).waitFor()
  await inspector.getByText('88 / 100', { exact: true }).waitFor()
  assert.ok(calls.some(call => call.join('|') === 'POST|/api/candidates/rank|PLC commissioning'))
  await role.fill('No match fixture')
  await role.press('Enter')
  await page.getByText('No saved candidates matched this role.').waitFor()
  await role.fill('Unavailable fixture')
  await role.press('Enter')
  await page.getByRole('alert').getByText('Role ranking is currently unavailable. Try again later.').waitFor()
  await page.getByRole('button', { name: 'Mark as viewed' }).click()
  await page.getByText('Marked as viewed.', { exact: true }).waitFor()
  await page.locator('#override-department').selectOption('d_sw')
  await page.getByText('Department updated.', { exact: true }).waitFor()
  await openMailTab(candidateLink('S. BodyOnly'), bodyOnlyMail)
  await page.getByRole('button', { name: 'Open resume & OCR text' }).click()
  await page.getByRole('alert').getByText('No linked resume attachment found for this candidate.').waitFor()
  await openMailTab(candidateLink('A. Sharma'), resumeMail)
  for (const [pattern, handler] of popupRoutes) await context.unroute(pattern, handler)
  await page.getByRole('button', { name: 'Open resume & OCR text' }).click()
  await page.getByRole('heading', { name: 'Attachments & side-by-side viewer', exact: true }).waitFor()
  await page.getByText('Email content', { exact: true }).waitFor()
  await page.getByText('Attached CV for the robotics role.', { exact: true }).waitFor()
  await page.getByRole('link', { name: 'Open in All mails' }).waitFor()

  // 4. Departments page: create duplicate 409, create valid, add skill & save, deactivate
  await page.locator('nav a[href="/departments"]').click()
  await page.getByRole('heading', { name: 'Departments & skill rules', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Add department' }).click()
  await page.getByPlaceholder('e.g. Embedded Firmware').fill('Robotics & Automation')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByText('A department with that name already exists', { exact: true }).waitFor()
  await page.getByPlaceholder('e.g. Embedded Firmware').fill('Embedded Firmware')
  await page.getByPlaceholder('C, RTOS, STM32, SPI, I2C').fill('C, RTOS')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('heading', { name: 'Embedded Firmware', exact: true }).waitFor()
  const firmware = page.locator('article', { hasText: 'Embedded Firmware' })
  const skillInput = firmware.getByLabel('Add skill to Embedded Firmware')
  await skillInput.fill('STM32, SPI, rtos, , stm32')
  await firmware.getByRole('button', { name: 'Remove STM32', exact: true }).waitFor()
  await firmware.getByRole('button', { name: 'Remove SPI', exact: true }).waitFor()
  await skillInput.fill('I2C')
  await skillInput.press(',')
  await firmware.getByRole('button', { name: 'Remove I2C', exact: true }).waitFor()
  await firmware.getByRole('button', { name: 'Save skills' }).click()
  await page.getByText('Skills saved.', { exact: true }).waitFor()
  assert.deepEqual(calls.find(call => call[0] === 'PATCH' && call[1] === '/api/departments/d_new')?.[2],
    { requiredSkills: ['C', 'RTOS', 'STM32', 'SPI', 'I2C'] })
  await skillInput.fill('UART')
  const savedWithUart = page.waitForResponse(response => response.url().endsWith('/api/departments/d_new') &&
    response.request().method() === 'PATCH')
  await firmware.getByRole('button', { name: 'Save skills' }).click()
  const saved = await savedWithUart
  assert.equal(saved.status(), 200)
  assert.deepEqual(saved.request().postDataJSON(),
    { requiredSkills: ['C', 'RTOS', 'STM32', 'SPI', 'I2C', 'UART'] })
  await page.locator('article', { hasText: 'Embedded Firmware' }).getByRole('button', { name: 'Deactivate' }).click()
  await page.locator('article', { hasText: 'Embedded Firmware' }).getByText('inactive', { exact: true }).waitFor()

  // Wide PC viewport check (1920x1080) & priority color assertions
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(url + 'resumes')
  await page.locator('tr[data-priority="view_first"] .pill.online').waitFor()
  await page.locator('tr[data-priority="low"] .pill.error').waitFor()
  const wideWorkspace = await page.locator('main.workspace').evaluate(el => el.getBoundingClientRect().width)
  assert.ok(wideWorkspace > 1400, 'Expected wider workspace on 1920px viewport, got ' + wideWorkspace)

  // Responsive overflow check at 390px and dark mode
  await page.setViewportSize({ width: 390, height: 800 })
  for (const path of ['/', '/categories', '/resumes', '/departments']) {
    await page.goto(url + path.slice(1))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Overflow on ' + path)
  }
  aiEnabled = false
  await page.goto(url + 'resumes')
  await page.getByText('Rank candidates for a role', { exact: true }).press('Enter')
  await page.getByText('Role ranking is paused. Saved profiles are available below.').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Rank candidates', exact: true }).isDisabled())
  await candidateLink('A. Sharma').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Overflow with mobile ranking panel open')
  console.log('Phase 2 checks passed')
}
