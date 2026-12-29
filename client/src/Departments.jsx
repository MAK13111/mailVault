import { useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { request } from './attachmentApi'
import { addSkill, departmentCountsMap, parseSkillsInput } from './analysisData'
import { ErrorNotice, Loading, useResource } from './Resource'
import './analysis.css'

const title = 'Departments & skill rules'

function sameSkills(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function DepartmentCard({ department, count, onSaved }) {
  const [skills, setSkills] = useState(department.requiredSkills || [])
  const [newSkill, setNewSkill] = useState('')
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(department.name)
  const [description, setDescription] = useState(department.description || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const saveSkillsButton = useRef(null)

  useEffect(() => {
    setSkills(department.requiredSkills || [])
    setName(department.name)
    setDescription(department.description || '')
  }, [department.id, department.name, department.description, department.requiredSkills])

  const skillsToSave = addSkill(skills, newSkill)
  const skillsDirty = !sameSkills(skillsToSave, department.requiredSkills || [])

  async function patch(body, message) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await request('/departments/' + encodeURIComponent(department.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      setNotice(message)
      setEditing(false)
      onSaved()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  function commitSkills(value) {
    setSkills(current => addSkill(current, value))
    setNewSkill('')
  }

  return (
    <article className="panel dept-card">
      <div className="space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-snug wrap-anywhere">{department.name}</h2>
            <p className="muted text-[13px] mt-0.5">
              {count.toLocaleString('en-IN')} {count === 1 ? 'candidate' : 'candidates'}
              {department.description ? ' \u00b7 ' + department.description : ''}
            </p>
          </div>
          <span className={'pill shrink-0 ' + (department.isActive ? 'online' : 'checking')}>
            {department.isActive ? 'active' : 'inactive'}
          </span>
        </header>

        {editing && (
          <div className="breakdown-box space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium muted">Name</span>
              <input
                type="text"
                className="analysis-input w-full"
                value={name}
                onChange={event => setName(event.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium muted">Description</span>
              <input
                type="text"
                className="analysis-input w-full"
                value={description}
                onChange={event => setDescription(event.target.value)}
              />
            </label>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                className="primary-action py-1 px-3 text-xs"
                disabled={busy || !name.trim()}
                onClick={() => patch({ name: name.trim(), description: description.trim() }, 'Department details updated.')}
              >
                Save details
              </button>
              <button
                type="button"
                className="outline-action"
                onClick={() => { setEditing(false); setName(department.name); setDescription(department.description || '') }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5" aria-label={department.name + ' skills'}>
          {skills.map(skill => (
            <span key={skill} className="skill-chip">
              {skill}
              <button
                type="button"
                className="skill-remove"
                aria-label={'Remove ' + skill}
                onClick={() => setSkills(current => current.filter(item => item !== skill))}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          {!skills.length && <span className="muted text-xs">No required skills configured.</span>}
        </div>
      </div>

      <div className="space-y-2 pt-3 border-t border-(--outline-variant)">
        <input
          type="text"
          className="analysis-input font-mono text-xs w-full"
          placeholder="e.g. PLC, ROS, SCADA"
          aria-label={'Add skill to ' + department.name}
          value={newSkill}
          onChange={event => {
            const value = event.target.value
            if (value.includes(',')) commitSkills(value)
            else setNewSkill(value)
          }}
          onBlur={event => {
            if (event.relatedTarget !== saveSkillsButton.current) commitSkills(newSkill)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              commitSkills(newSkill)
            }
          }}
        />

        <button
          type="button"
          className="save-tinted"
          ref={saveSkillsButton}
          disabled={busy || !skillsDirty}
          onClick={() => {
            commitSkills(newSkill)
            patch({ requiredSkills: skillsToSave }, 'Skills saved.')
          }}
        >
          {busy ? 'Saving...' : 'Save skills'}
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <button type="button" className="muted hover:underline" onClick={() => setEditing(value => !value)}>
            {editing ? 'Hide editor' : 'Edit details'}
          </button>
          <button
            type="button"
            className="muted hover:underline"
            disabled={busy}
            onClick={() => patch(
              { isActive: !department.isActive },
              department.isActive ? 'Department deactivated.' : 'Department activated.'
            )}
          >
            {department.isActive ? 'Deactivate' : 'Activate'}
          </button>
        </div>

        {error && <p role="alert" className="error rounded-control p-2 text-xs">{error}</p>}
        {notice && <p role="status" className="online rounded-control p-2 text-xs">{notice}</p>}
      </div>
    </article>
  )
}

export default function Departments() {
  const [revision, setRevision] = useState(0)
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [skillsText, setSkillsText] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const list = useResource('/departments', revision)
  const stats = useResource('/stats', revision)
  const countsMap = departmentCountsMap(stats.data?.analysis?.byDepartment)
  const items = list.data?.items || []

  useEffect(() => {
    document.title = title + ' | MailVault'
    window.scrollTo(0, 0)
  }, [])

  async function create(event) {
    event.preventDefault()
    if (!name.trim() || creating) return
    setCreating(true)
    setError('')
    setNotice('')
    try {
      await request('/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          requiredSkills: parseSkillsInput(skillsText),
        }),
      })
      setName('')
      setDescription('')
      setSkillsText('')
      setShowAdd(false)
      setNotice('Department created.')
      setRevision(n => n + 1)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>{title}</h1>
          <p className="muted mt-2">
            Manage departments and matching skills. Saved changes inform future resume analysis.
          </p>
        </div>
        <button
          type="button"
          className="primary-action shrink-0"
          aria-expanded={showAdd}
          onClick={() => { setShowAdd(value => !value); setError('') }}
        >
          <Plus size={16} aria-hidden="true" />
          Add department
        </button>
      </div>

      {notice && <p role="status" className="online rounded-control p-3 text-[13px]">{notice}</p>}

      {showAdd && (
        <form onSubmit={create} className="panel p-5 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 flex-1 min-w-48">
            <span className="text-xs font-medium muted">Department name</span>
            <input
              type="text"
              className="analysis-input"
              placeholder="e.g. Embedded Firmware"
              value={name}
              onChange={event => setName(event.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-48">
            <span className="text-xs font-medium muted">Description (optional)</span>
            <input
              type="text"
              className="analysis-input"
              placeholder="e.g. MCU & firmware engineering"
              value={description}
              onChange={event => setDescription(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-60">
            <span className="text-xs font-medium muted">Starting skills (comma-separated)</span>
            <input
              type="text"
              className="analysis-input font-mono text-xs"
              placeholder="C, RTOS, STM32, SPI, I2C"
              value={skillsText}
              onChange={event => setSkillsText(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="primary-action" disabled={creating || !name.trim()}>
              {creating ? 'Creating...' : 'Create'}
            </button>
            <button type="button" className="outline-action px-3 py-2" onClick={() => setShowAdd(false)}>
              Cancel
            </button>
          </div>
          {error && <p role="alert" className="error rounded-control p-2.5 text-xs w-full">{error}</p>}
        </form>
      )}

      {list.error ? <ErrorNotice resource={list} /> : !list.data ? <Loading label="departments" /> : !items.length ? (
        <div className="panel p-8 text-center">
          <h2 className="font-semibold">No departments configured yet.</h2>
          <p className="muted mt-2">Add a department and its required skills to start scoring resumes.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 items-stretch">
          {items.map(item => (
            <DepartmentCard
              key={item.id}
              department={item}
              count={countsMap.get(item.id) || 0}
              onSaved={() => setRevision(n => n + 1)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
