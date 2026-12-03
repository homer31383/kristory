import './dom-shim'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { ONE_LINE_AT_LEAST, fitScript, inkSpan, scriptLine, titleFont } from '../src/book/scriptFit'
import { bookWording } from '../src/book/cover'
import { BookCoverView, type CoverData } from '../src/book/layouts'
import { contrast } from '../src/book/pageColor'
import { bookTheme } from '../src/book/tokens'

// The covers' script title boxes: [max size, box width] (Main, CoverScript, BackCover, Main's subtitle).
const BOXES: [string, number, number][] = [['A front', 64, 550], ['B front', 104, 552], ['A back', 36, 502], ['A subtitle', 34, 550]]
const TITLES = [
  'Us',
  'The Kristory',
  'Our First Year',
  "Grandma and Grandpa's Year",
  'A Year of Little Things and Big Adventures',
  'Supercalifragilisticexpialidocious',
  'The Long Summer of Twenty Twenty Six, With Everyone We Love, At the Lake House and Beyond, Every Single Day',
  'WWW MMM KKK',
]

test('a script title stays inside its box at any length, on two lines at most', () => {
  for (const [, max, width] of BOXES) {
    for (const t of TITLES) {
      const fit = fitScript(t, max, width)
      assert.ok(fit.lines.length >= 1 && fit.lines.length <= 2, t)
      assert.ok(fit.size >= 1 && fit.size <= max, t)
      assert.equal(fit.lines.join(' '), t)
      for (const s of inkSpan(fit, width)) {
        assert.ok(s.left >= 0 && s.right <= width, `${t} at ${fit.size}: ${s.left} to ${s.right} of ${width}`)
      }
    }
  }
})

test('short titles keep one line at the largest size; long ones wrap before shrinking far', () => {
  assert.deepEqual(fitScript('The Kristory', 64, 550), { size: 64, lines: ['The Kristory'] })
  assert.deepEqual(fitScript('The Kristory', 104, 552).lines, ['The Kristory'])
  const long = fitScript("A Year of Little Things and Big Adventures", 64, 550)
  assert.equal(long.lines.length, 2)
  assert.ok(long.size >= 64 * ONE_LINE_AT_LEAST)
  // One word cannot wrap: it shrinks.
  const word = fitScript('Supercalifragilisticexpialidocious', 104, 552)
  assert.equal(word.lines.length, 1)
  assert.ok(word.size < 104)
  assert.deepEqual(fitScript('', 64, 550).lines, [])
})

test('the measure counts the ink of swashes past the last letter', () => {
  const k = scriptLine('K')
  assert.ok(k.right > k.adv)
  assert.ok(scriptLine('The Kristory').adv > scriptLine('Kristory').adv)
})

test('the setting: only script changes the cover data; anything else is the cover default', () => {
  assert.equal(titleFont(undefined), 'cover')
  assert.equal(titleFont('bogus'), 'cover')
  const base = { title: 'Summer', theme: 'navy' }
  assert.deepEqual(bookWording({ ...base, cover_title_font: 'cover', cover_subtitle_script: true }), bookWording(base))
  const s = bookWording({ ...base, cover_title_font: 'script', cover_subtitle_script: true })
  assert.equal(s.titleFont, 'script')
  assert.equal(s.subtitleScript, true)
})

const COVER: CoverData = { title: 'The Kristory', subtitle: 'Our First Year', byline: 'Chris & Krista', dateLine: 'Summer 2026', dedication: '', theme: 'navy', marks: 'colors', backQuote: 'The end.' }
const render = (cover: CoverData, which: 'front' | 'back', style: 'a' | 'b') => renderToStaticMarkup(createElement(BookCoverView, { which, style, cover }))

test('covers: the default is the old markup, the script sets every title and the subtitle switch on style A', () => {
  for (const style of ['a', 'b'] as const) {
    for (const which of ['front', 'back'] as const) {
      assert.equal(render({ ...COVER, titleFont: 'cover', subtitleScript: true }, which, style), render(COVER, which, style))
    }
  }
  const aFront = render({ ...COVER, titleFont: 'script' }, 'front', 'a')
  assert.equal((aFront.match(/data-script-title/g) ?? []).length, 1)
  assert.equal((render({ ...COVER, titleFont: 'script', subtitleScript: true }, 'front', 'a').match(/data-script-title/g) ?? []).length, 2)
  assert.match(render({ ...COVER, titleFont: 'script' }, 'back', 'a'), /data-script-title/)
  const bFront = render({ ...COVER, titleFont: 'script' }, 'front', 'b')
  assert.match(bFront, /data-script-title/)
  // B's back cover already prints its title in the script: unchanged.
  assert.equal(render({ ...COVER, titleFont: 'script' }, 'back', 'b'), render(COVER, 'back', 'b'))
})

test('contrast of the script titles is as before: at least 4.5 to 1 on both cover styles', () => {
  const c = bookTheme('navy').color
  assert.ok(contrast(c.paper, c.plum) >= 4.5) // style A
  assert.ok(contrast(c.cream, c.navy1) >= 4.5) // style B, the navy's lightest stop
  assert.ok(contrast(c.gold, c.navy1) >= 4.5) // style B's initial
})
