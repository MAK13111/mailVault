import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, FileText, SlidersHorizontal } from 'lucide-react'
import { request } from './attachmentApi'
import { currentMailbox, linkedMailPath } from './connection'
import {
  PRIORITIES,
  WORK_MODES,
  breakdownTextClass,
  candidatesPath,
  departmentCountsMap,
  formatResumeScore,
  priorityTextClass,
  priorityTone,
  scoreRunDates,
  splitSkills,
} from './analysisData'
import { ErrorNotice, Loading, useResource } from './Resource'
import AiProgressBar from './AiProgressBar'
import RoleRanking from './RoleRanking'
import './analysis.css'

const shortDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short',
})
const title = 'Resumes & candidate ranking'

const sectionLabels = [
  ['experience', 'Practical experience'],
  ['projects', 'Projects'],
  ['skills', 'Skills'],
  ['industryRelevance', 'Industry relevance'],
  ['strengths', 'Strengths'],
]

function ResumeSections({ sections }) {
  return (
    <section aria-label="Resume score breakdown" className="breakdown-box space-y-2">
      <h3 className="font-semibold">Resume score breakdown</h3>
      {sectionLabels.map(([key, label]) => {
        const section = sections[key]
        if (!section) return null
        const items = section.items || []
        return (
          <details className="border-t border-(--outline-variant) pt-2" key={key}>
            <summary className="cursor-pointer">
              <span>{label}</span>
              <span className={'float-right font-mono ' + breakdownTextClass(section.score, 100)}>
                {formatResumeScore(section.score)}
              </span>
            </summary>
            <p className="muted mt-2">{section.reason}</p>
            {!!items.length && <ul className="mt-1 list-disc pl-5">
              {items.map((item, index) => <li key={index}>{item}</li>)}
            </ul>}
          </details>
        )
      })}
    </section>
  )
}

function CandidateInspector({ row, departments, onUpdated }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
  }, [row.id])

  const activeDepartments = departments.filter(item => item.isActive)
  const currentDeptValue = row.department?.id || ''
  const inactiveCurrent = row.department && !row.department.isActive ? row.department : null
  const score = formatResumeScore(row.resumeProfile?.overallScore)

  async function patch(changes, message) {
    setBusy(true)
    setError('')
    try {
      await request('/candidates/' + encodeURIComponent(row.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      })
      onUpdated(message)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  async function openResume() {
    const emailId = row.emailIds?.[0]
    if (!emailId || !row.fileId) {
      setError('No linked resume attachment found for this candidate.')
      return
    }
    setOpening(true)
    setError('')
    try {
      const mail = await request('/emails/' + encodeURIComponent(emailId))
      const match = (mail.attachments || []).find(file => file.fileId === row.fileId)
      if (match) navigate('/attachments/' + encodeURIComponent(match.id))
      else setError('No linked resume attachment found for this candidate.')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setOpening(false)
    }
  }

  return (
    <aside aria-label="Candidate details" className="panel p-6 space-y-4 wrap-anywhere">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug">{row.name || 'Unnamed candidate'}</h2>
        </div>
        <div className="text-right shrink-0">
          {score != null ? (
            <span className={'font-display text-2xl font-semibold whitespace-nowrap ' + priorityTextClass(row.priority)}>
              {score}
            </span>
          ) : (
            <span className="pill checking whitespace-nowrap">Unrated</span>
          )}
        </div>
      </div>

      {row.resumeProfile?.sections && <ResumeSections sections={row.resumeProfile.sections} />}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="override-department" className="text-xs font-medium muted">
            Department (user override)
          </label>
          {row.departmentSource === 'user' && (
            <span className="pill cat-resume font-mono">source: user</span>
          )}
        </div>
        <select
          id="override-department"
          className="analysis-select w-full"
          value={currentDeptValue}
          disabled={busy}
          onChange={event => {
            const value = event.target.value || null
            patch({ departmentId: value }, value ? 'Department updated.' : 'Set to unassigned.')
          }}
        >
          <option value="">Unassigned</option>
          {inactiveCurrent && (
            <option value={inactiveCurrent.id} disabled>{inactiveCurrent.name} (inactive)</option>
          )}
          {activeDepartments.map(item => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <button
          type="button"
          className="outline-action w-full py-2 text-[13px]"
          disabled={busy}
          onClick={() => patch({ isViewed: !row.isViewed }, row.isViewed ? 'Marked as unviewed.' : 'Marked as viewed.')}
        >
          {row.isViewed ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
          {row.isViewed ? 'Mark as unviewed' : 'Mark as viewed'}
        </button>
        <button
          type="button"
          className="primary-action w-full"
          disabled={opening}
          onClick={openResume}
        >
          <FileText size={15} aria-hidden="true" />
          {opening ? 'Opening...' : 'Open resume & OCR text'}
        </button>
      </div>

      {error && <p role="alert" className="error rounded-control p-3 text-[13px]">{error}</p>}
    </aside>
  )
}

export default function Resumes() {
  const [params] = useSearchParams()
  const initialPriority = PRIORITIES.some(p => p.key === params.get('priority')) ? params.get('priority') : 'all'
  const initialMode = WORK_MODES.includes(params.get('workMode')) ? params.get('workMode') : 'all'
  const [department, setDepartment] = useState(params.get('department') || 'all')
  const [priority, setPriority] = useState(initialPriority)
  const [workMode, setWorkMode] = useState(initialMode)
  const [sort, setSort] = useState(params.get('sort') === 'recent' ? 'recent' : 'rating')
  const [draft, setDraft] = useState({ skill: '', minScore: '', from: '', to: '' })
  const [filters, setFilters] = useState(draft)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(n => n + 1)
  const [notice, setNotice] = useState('')
  const [scoring, setScoring] = useState(null)
  const [scoreError, setScoreError] = useState('')

  const list = useResource(candidatesPath({ department, priority, workMode, sort, page, ...filters }), revision)
  const departmentsResource = useResource('/departments', revision)
  const stats = useResource('/stats', revision)
  const scoringStatus = useResource('/ai/score-resumes', revision)
  const combined = currentMailbox() === 'both'
  const reanalysis = useResource('/ai/reanalyze-resumes', revision)

  const ai = stats.data?.analysis?.ai
  const scoreProgress = scoringStatus.data
  const scoreActive = Boolean(scoreProgress?.active)
  const scoreCounts = scoreProgress && scoreProgress.scored.toLocaleString('en-IN') +
    ' of ' + scoreProgress.total.toLocaleString('en-IN') + ' resumes scored'
  const reanalysisJobs = reanalysis.data?.jobs ?? (reanalysis.data?.job ? [{ job: reanalysis.data.job }] : [])
  const reanalysisActive = reanalysisJobs.some(({ job }) => !job.completedAt)
  const scoreAllowed = ai?.enabled && ai.pauseReason !== 'BACKLOG_APPROVAL_REQUIRED'
  const aiWorking = Boolean(ai?.enabled && !ai.pauseReason && ai.pending)

  useEffect(() => {
    if ((!scoreActive && !reanalysisActive && !aiWorking) || stats.refreshing || scoringStatus.refreshing ||
      reanalysis.refreshing) return
    const timer = setTimeout(() => setRevision(n => n + 1), 5000)
    return () => clearTimeout(timer)
  }, [scoreActive, reanalysisActive, aiWorking, stats.refreshing, stats.data, scoringStatus.refreshing, scoreProgress,
    reanalysis.refreshing, reanalysis.data])

  async function startScoring(action) {
    setScoring(action)
    setScoreError('')
    setNotice('')
    try {
      const result = await request('/ai/' + action, { method: 'POST' })
      if (result.warning) setScoreError(result.warning)
      if (action === 'score-resumes') setNotice('Resume scoring queued.')
      refresh()
    } catch (error) {
      setScoreError(error.message)
    } finally {
      setScoring(null)
    }
  }

  const data = list.data
  const departments = departmentsResource.data?.items || []
  const countsMap = departmentCountsMap(stats.data?.analysis?.byDepartment)
  const totalCandidates = stats.data?.analysis?.byDepartment?.reduce((sum, item) => sum + (item.count || 0), 0)

  useEffect(() => {
    document.title = title + ' | MailVault'
    window.scrollTo(0, 0)
  }, [])

  const row = data?.items?.find(item => item.id === selected) || data?.items?.[0] || null
  const pages = data ? Math.ceil(data.total / 25) : 0
  const filtered = department !== 'all' || priority !== 'all' || workMode !== 'all' || filters.skill || filters.minScore || filters.from || filters.to

  function resetFilters() {
    const empty = { skill: '', minScore: '', from: '', to: '' }
    setDraft(empty)
    setFilters(empty)
    setDepartment('all')
    setPriority('all')
    setWorkMode('all')
    setPage(1)
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>{title}</h1>
          <p className="muted mt-2">
            {totalCandidates != null ? totalCandidates.toLocaleString('en-IN') + ' candidates ' : 'Candidates '}
            sorted {sort === 'recent' ? 'most recent first' : 'by resume score'}.
          </p>
        </div>
        <Link to="/departments" className="outline-action py-2 px-4 text-[13px] shrink-0">
          <SlidersHorizontal size={15} aria-hidden="true" />
          Edit department skills
        </Link>
      </div>

      <section className="panel flex flex-wrap items-center justify-between gap-3 p-4" aria-label="Resume scoring">
        <div>
          <p className="font-semibold">Resume scoring</p>
          <p className="muted text-sm">{combined ? 'Scores resumes from both mailboxes for this month and last month in Kolkata.'
            : 'Covers this month and last month in Kolkata.'}</p>
          {ai && !scoreAllowed && <p className="muted mt-1 text-sm">Enable resume analysis on the server to start scoring.</p>}
          {scoreError && <p role="alert" className="error mt-2 rounded-control p-2 text-sm">{scoreError}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="primary-action" onClick={() => startScoring('score-resumes')}
            disabled={Boolean(scoring) || scoreActive || reanalysisActive || !scoreAllowed}>
            {scoring === 'score-resumes' ? 'Starting scoring...' : 'Score resumes from the past 2 months'}
          </button>
          <button type="button" className="outline-action" onClick={() => startScoring('reanalyze-resumes')}
            disabled={Boolean(scoring) || scoreActive || reanalysisActive || !scoreAllowed}>
            {scoring === 'reanalyze-resumes' ? 'Queuing reanalysis...' : 'Reanalyze All the Resumes'}
          </button>
        </div>
        {scoringStatus.error && <div className="w-full"><ErrorNotice resource={scoringStatus}/></div>}
        {!scoreProgress && !scoringStatus.error && <p role="status" className="muted text-sm">Checking resume counts…</p>}
        {scoreProgress && <div className="w-full text-sm">
          <p role="status">
            {(scoreActive || scoreProgress.job) && <>
              <strong>{scoreActive ? (ai?.pauseReason ? 'Resume scoring paused' : 'Resume scoring in progress') : 'Resume scoring complete'}</strong>
              {' · '}
            </>}
            {scoreRunDates(scoreProgress)}. {scoreCounts} · {scoreProgress.pending.toLocaleString('en-IN')} remaining
            {scoreProgress.failed > 0 && ' · ' + scoreProgress.failed.toLocaleString('en-IN') + ' failed'}.
          </p>
          <progress className="w-full h-2 accent-(--primary)" aria-label="Resume scoring progress" aria-valuetext={scoreCounts}
            value={scoreProgress.scored} max={scoreProgress.total || 1}/>
        </div>}
        {reanalysis.error && <div className="w-full"><ErrorNotice resource={reanalysis}/></div>}
        {reanalysisJobs.map(({ email, job }) => <div key={job.id} className="w-full text-sm">
          <p role="status">
            {email && <><strong>{email}</strong>{' · '}</>}
            {job.completedAt ? 'Reanalysis complete' : ai?.pauseReason ? 'Reanalysis paused' : 'Reanalysis in progress'}.
            {' '}{job.done} of {job.total} resumes updated.
            {job.failed > 0 && ` ${job.failed} could not be updated.`}
          </p>
          <progress className="w-full h-2 accent-(--primary)"
            aria-label={email ? `Resume reanalysis progress for ${email}` : 'Resume reanalysis progress'}
            value={job.done} max={job.total || 1}/>
        </div>)}
      </section>

      {ai && <AiProgressBar ai={ai} onRetried={combined ? undefined : refresh}/>}
      <RoleRanking ai={ai} />

      <div className="panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by department"
            className="analysis-select"
            value={department}
            onChange={event => { setDepartment(event.target.value); setPage(1) }}
          >
            <option value="all">
              All departments{totalCandidates != null ? ' (' + totalCandidates.toLocaleString('en-IN') + ')' : ''}
            </option>
            {departments.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}{countsMap.has(item.id) ? ' (' + countsMap.get(item.id) + ')' : ''}
              </option>
            ))}
            <option value="unassigned">
              Unassigned{countsMap.has('unassigned') ? ' (' + countsMap.get('unassigned') + ')' : ''}
            </option>
          </select>

          <div role="group" aria-label="Priority filter" className="segments">
            {PRIORITIES.map(item => (
              <button
                key={item.key}
                type="button"
                aria-pressed={priority === item.key}
                onClick={() => { setPriority(item.key); setPage(1) }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by work mode"
            className="analysis-select"
            value={workMode}
            onChange={event => { setWorkMode(event.target.value); setPage(1) }}
          >
            <option value="all">All work modes</option>
            {WORK_MODES.map(mode => (
              <option key={mode} value={mode}>{mode}</option>
            ))}
          </select>
          <select
            aria-label="Sort candidates"
            className="analysis-select"
            value={sort}
            onChange={event => { setSort(event.target.value); setPage(1) }}
          >
            <option value="rating">Best resume score</option>
            <option value="recent">Most recent</option>
          </select>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault()
        const minScore = draft.minScore === '' ? '' : String(Number(draft.minScore))
        setFilters({ ...draft, skill: draft.skill.trim(), minScore })
        setPage(1)
      }}>
        <label className="min-w-0 grow text-sm font-medium">
          Skill
          <input type="search" className="analysis-input mt-1 block w-full" value={draft.skill}
            onChange={event => setDraft({ ...draft, skill: event.target.value })} maxLength={100} placeholder="e.g. PLC" />
        </label>
        <label className="text-sm font-medium">
          Minimum resume score
          <input type="number" className="analysis-input mt-1 block w-full" value={draft.minScore}
            onChange={event => setDraft({ ...draft, minScore: event.target.value })} min={1} max={100} />
        </label>
        <label className="text-sm font-medium">
          Received from
          <input type="date" className="analysis-input mt-1 block w-full" value={draft.from}
            max={draft.to || undefined} onChange={event => setDraft({ ...draft, from: event.target.value })} />
        </label>
        <label className="text-sm font-medium">
          Received to
          <input type="date" className="analysis-input mt-1 block w-full" value={draft.to}
            min={draft.from || undefined} onChange={event => setDraft({ ...draft, to: event.target.value })} />
        </label>
        <button className="outline-action py-2" type="submit">Apply filters</button>
        {filtered && <button className="outline-action py-2" type="button" onClick={resetFilters}>Reset filters</button>}
      </form>

      {notice && <p role="status" className="online rounded-control p-3 text-[13px]">{notice}</p>}
      {list.error ? <ErrorNotice resource={list} /> : !data ? <Loading label="candidates" /> : !row ? (
        <div className="panel p-8 text-center">
          <h2 className="font-semibold">{filtered ? 'No candidates match these filters.' : 'No saved resume profiles yet.'}</h2>
          <p className="muted mt-2">
            {filtered ? 'Reset filters to see all saved profiles.' : 'Profiles appear after qualifying attachments complete resume analysis.'}
          </p>
        </div>
      ) : (
        <div className="split-grid">
          <div className="panel min-w-0">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Candidates table">
              <table className="analysis-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Department</th>
                    <th>Skills</th>
                    <th>Resume score</th>
                    <th>Work / Field</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(item => {
                    const { visible, overflow } = splitSkills(item.skills, 3)
                    const rating = formatResumeScore(item.resumeProfile?.overallScore)
                    const emailId = item.emailIds?.[0]
                    const name = item.name || 'Unnamed candidate'
                    const candidate = <>
                      <span className={item.isViewed ? 'viewed-dot' : 'unviewed-dot'} title={item.isViewed ? 'Viewed' : 'Unviewed'} />
                      {name}
                    </>
                    const candidateClass = 'flex items-center gap-2 text-left font-medium text-sm wrap-anywhere'
                    return (
                      <tr
                        key={item.id}
                        data-selected={row.id === item.id}
                        data-priority={item.priority}
                        onClick={event => {
                          if (event.target.closest('a')) return
                          const link = event.currentTarget.querySelector('a')
                          if (link) link.click()
                          else setSelected(item.id)
                        }}
                      >
                        <td>
                          {emailId ? (
                            <Link to={linkedMailPath(emailId)} target="_blank" rel="noopener noreferrer"
                              aria-label={name + ' (opens mail in a new tab)'}
                              className={candidateClass + ' hover:underline'} onClick={() => setSelected(item.id)}>
                              {candidate}
                            </Link>
                          ) : (
                            <button type="button" className={candidateClass} aria-pressed={row.id === item.id}>
                              {candidate}
                            </button>
                          )}
                        </td>
                        <td className="text-[13px]">{item.department?.name || 'Unassigned'}</td>
                        <td>
                          <div className="grid max-w-md grid-cols-2 gap-1 xl:max-w-none">
                            {visible.map(skill => <span key={skill} title={skill} className="skill-chip min-w-0 overflow-hidden">
                              <span className="truncate">{skill}</span>
                            </span>)}
                            {overflow > 0 && <span className="skill-chip skill-chip-more" aria-label={overflow + ' more skills'}>+{overflow}</span>}
                            {!visible.length && <span className="muted text-xs">{'\u2014'}</span>}
                          </div>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            {rating != null && <span className={'font-mono text-xs font-semibold ' + priorityTextClass(item.priority)}>{rating}</span>}
                            <span className={'pill ' + priorityTone(item.priority)}>{item.priority}</span>
                          </span>
                        </td>
                        <td className="font-mono text-xs muted whitespace-nowrap">
                          {item.workMode === 'not_stated' && item.fieldWork === 'not_stated'
                            ? 'not_stated'
                            : item.workMode + ' \u00b7 field: ' + item.fieldWork}
                        </td>
                        <td className="font-mono text-xs muted whitespace-nowrap">
                          {item.receivedAt ? shortDate.format(new Date(item.receivedAt)) : '\u2014'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <footer className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs border-t border-(--outline-variant)">
                <span className="mr-auto muted">{data.total.toLocaleString('en-IN')} matching</span>
                <button type="button" className="outline-action" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                Page {page} of {pages}
                <button type="button" className="outline-action" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </footer>
            )}
          </div>
          <CandidateInspector row={row} departments={departments} onUpdated={message => { setNotice(message); setRevision(n => n + 1) }} />
        </div>
      )}
    </section>
  )
}
