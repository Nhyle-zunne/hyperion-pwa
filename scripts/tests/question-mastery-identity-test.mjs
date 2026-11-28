import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { questionsForDelivery } from '../../supabase/functions/_shared/bankCodec.ts'

const csv = 'No,Question,A,B,C,D,Answer,Explanation\n5,Question five,One,Two,Three,Four,A,Explanation\n8,Question eight,One,Two,Three,Four,B,Explanation'
for (const [path, prefix, usesSourceNumber] of [
  ['deck/oic_nw_c5.csv.enc', 'D-F1-C5', false],
  ['deck/oic_nw_c7.csv.enc', 'D-F1-C7', true],
  ['deck/oic_nw_c10.csv.enc', 'D-F2-C10', true],
  ['engine_ew/ew_c1.csv.enc', 'EW-C1', true],
  ['deck_mgt/dm_c1.csv.enc', 'DM-C1', true],
  ['engine_mgt/em_c1.csv.enc', 'EM-C1', true]
]) {
  const full = questionsForDelivery(path, csv, false, true)
  const sampled = questionsForDelivery(path, csv, true, true)
  assert.deepEqual(full.map(question => question.id), [`${prefix}-001`, `${prefix}-002`])
  assert.deepEqual(full.map(question => question.canonicalQuestionId), usesSourceNumber
    ? [`${prefix}-005`, `${prefix}-008`]
    : [`${prefix}-001`, `${prefix}-002`])
  for (const question of sampled) {
    assert.equal(question.canonicalQuestionId, full.find(item => item.questionText === question.questionText).canonicalQuestionId)
  }
}

const gmdss = questionsForDelivery('gmdss/c1_part1.csv.enc',
  'Question,Type,Option1,Option2,Option3,Option4,Option5,Option6,Explanation,Answer,Point,Section\nFixture question,Choice,One,Two,,,,,Explanation,1,1,',
  true, true)
assert.equal(gmdss[0].canonicalQuestionId, 'G-C1-P1-001')
console.log('PASS: all reviewer tracks emit the shared mastery IDs and retain existing session IDs')

const legacyEdge = await readFile(new URL('../../supabase/functions/question-bank/index.ts', import.meta.url), 'utf8')
assert.match(legacyEdge, /let body:[^\n]*includeCanonicalIds\?: boolean/,
  'Direct Edge request typing includes the opt-in canonical-ID field used by the mastered-question client')
assert.match(legacyEdge, /allQuestions\.push\(\.\.\.questionsForDelivery\(assetPath, text, freeOnly, body\.includeCanonicalIds === true\)\)/,
  'Direct Edge question delivery honors canonical-ID requests when GitHub Worker mode is disabled')
