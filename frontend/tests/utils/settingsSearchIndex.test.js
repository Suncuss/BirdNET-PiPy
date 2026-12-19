/**
 * Settings search index: ranking, plus a contract that every entry points
 * at a real row in Settings.vue (a renamed/removed row would otherwise make
 * its search result silently jump to nothing).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SETTINGS_INDEX, SETTINGS_SECTIONS, searchSettings } from '@/utils/settingsSearchIndex'

const settingsVue = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../src/views/Settings.vue'), 'utf8'
)
const ids = (q) => searchSettings(q).map((e) => e.id)

describe('settings search index contract', () => {
  it('has unique ids, known sections and known parents', () => {
    const all = SETTINGS_INDEX.map((e) => e.id)
    expect(new Set(all).size).toBe(all.length)
    for (const e of SETTINGS_INDEX) {
      expect(SETTINGS_SECTIONS[e.section], e.id).toBeDefined()
      if (e.parent) expect(all, e.id).toContain(e.parent)
    }
  })

  it('tags a row in Settings.vue for every entry and a card for every section', () => {
    for (const e of SETTINGS_INDEX) {
      expect(settingsVue, e.id).toContain(`data-setting="${e.id}"`)
    }
    for (const section of Object.keys(SETTINGS_SECTIONS)) {
      expect(settingsVue, section).toContain(`data-setting-section="${section}"`)
    }
  })
})

describe('searchSettings', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(searchSettings('')).toEqual([])
    expect(searchSettings('   ')).toEqual([])
  })

  it('finds settings by the words people type, not just our labels', () => {
    expect(ids('telegram')).toEqual(['notification_services'])
    expect(ids('fahrenheit')).toEqual(['metric_units'])
    expect(ids('microphone')[0]).toBe('sources')
    expect(ids('timezone')[0]).toBe('location')
  })

  it('prefix-matches and ignores case and accents', () => {
    expect(ids('Quiet Ho')[0]).toBe('quiet_hours')
    expect(ids('CÉLSIUS')).toContain('metric_units')
  })

  it('requires every word to match', () => {
    expect(ids('rare species')).toContain('rare_species')
    expect(ids('rare zzz')).toEqual([])
  })

  it('ranks a label match above a keyword-only match', () => {
    const r = ids('password')
    expect(r.indexOf('change_password')).toBeLessThan(r.indexOf('auth'))
  })

  it('matches a section name to all of its settings', () => {
    const r = ids('notifications')
    const inSection = SETTINGS_INDEX.filter((e) => e.section === 'notifications').map((e) => e.id)
    expect(r).toEqual(expect.arrayContaining(inSection))
  })
})
