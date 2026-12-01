import assert from 'node:assert/strict'
import { reconcileC1Explanations, validateQuestionChanges } from '../../worker/githubBankPublisher.ts'
import { toSearchQuestions } from '../../supabase/functions/_shared/bankCodec.ts'
const path='engine_ew/ew_c1.csv.enc'
const csv=rows=>'No,Question,A,B,C,D,Ans\n'+rows.map((q,i)=>`${i+1},${q},Port,Starboard,Ahead,Astern,A`).join('\n')
assert.equal(typeof validateQuestionChanges,'function')
const previous=csv(['First question?','Second question?'])
const appended=validateQuestionChanges(path,previous,csv(['First question?','Second question?','Third question?']))
assert.equal(appended.appended,1);assert.equal(appended.changed,0)
const corrected=validateQuestionChanges(path,previous,csv(['Corrected first question?','Second question?']))
assert.equal(corrected.changed,1)
assert.throws(()=>validateQuestionChanges(path,previous,csv(['First question?'])),/remov|shorter/i)
assert.throws(()=>validateQuestionChanges(path,previous,csv(['Second question?','First question?'])),/reorder|position/i)
assert.throws(()=>validateQuestionChanges(path,previous,'broken'),/question|CSV/i)
assert.throws(()=>validateQuestionChanges('../../secrets',previous,previous),/path|destination/i)

const imageRef={sha256:'a'.repeat(64),mime:'image/png',placement:'question',alt:'Synthetic compass diagram'}
const encodeCell=value=>'"'+String(value).replace(/"/g,'""')+'"'
const mediaCsv=(metadata=JSON.stringify([imageRef]),column='HYPERION_MEDIA')=>
  'No,Question,A,B,C,D,Ans,Explanation,'+column+'\n'+
  '1,First question?,Port,Starboard,Ahead,Astern,A,,'+encodeCell(metadata)+'\n'+
  '2,Second question?,Port,Starboard,Ahead,Astern,A,,'
const withImages=mediaCsv()
assert.equal(toSearchQuestions(path,withImages)[0].imageAttachments.length,1)
assert.equal(validateQuestionChanges(path,withImages,withImages).changed,0)
const removedImage = validateQuestionChanges(path,withImages,mediaCsv(''))
assert.equal(removedImage.changed,1,'image-only edits must count as corrections')
assert.deepEqual(removedImage.corrections[0].before.imageAttachments,[imageRef])
assert.deepEqual(removedImage.corrections[0].after.imageAttachments,[])
const addedImage = validateQuestionChanges(path,previous,withImages)
assert.equal(addedImage.changed,1)
assert.deepEqual(addedImage.corrections[0].after.imageAttachments,[imageRef])

assert.throws(()=>validateQuestionChanges(path,withImages,previous),error=>
  error.status===409&&/HYPERION_MEDIA/.test(error.message)&&/explicit|intentional/i.test(error.message),
  'a legacy CSV must not silently remove existing photos')
assert.doesNotThrow(()=>validateQuestionChanges(path,withImages,withImages))
assert.doesNotThrow(()=>validateQuestionChanges(path,withImages,mediaCsv('')),
  'an explicit media column with empty cells permits intentional removal')
assert.doesNotThrow(()=>validateQuestionChanges(path,withImages,mediaCsv('',' hyperion_media ')))
assert.doesNotThrow(()=>validateQuestionChanges(path,withImages,mediaCsv('   ')))
assert.doesNotThrow(()=>validateQuestionChanges(path,previous,withImages),'legacy banks can acquire images')
for(const standardPath of ['deck/oic_nw_c1.csv.enc','deck_mgt/dm_c1.csv.enc','engine_mgt/em_c1.csv.enc']){
  assert.throws(()=>validateQuestionChanges(standardPath,withImages,previous),/HYPERION_MEDIA/)
}
assert.throws(()=>validateQuestionChanges(path,withImages,previous.replace('First question?','HYPERION_MEDIA')),
  /HYPERION_MEDIA/,'a media marker in question text is not a header')
for(const malformed of ['not JSON','[]',JSON.stringify({...imageRef}),
  JSON.stringify([{...imageRef,mime:'image/svg+xml'}]),JSON.stringify([imageRef,imageRef]),
  JSON.stringify([{...imageRef,alt:''}]),JSON.stringify([imageRef,{...imageRef,sha256:'bad'}])]){
  assert.throws(()=>validateQuestionChanges(path,withImages,mediaCsv(malformed)),
    /HYPERION_MEDIA.*invalid|invalid.*HYPERION_MEDIA/i,'malformed image metadata must not silently clear photos')
}
const c1Media='No,Question,A,B,C,D,Ans,Explanation,HYPERION_MEDIA\n'+
  '1,First question?,Port,Starboard,Ahead,Astern,A,Existing rationale,'+encodeCell(JSON.stringify([imageRef]))
const reconciledMedia=reconcileC1Explanations(c1Media,c1Media.replace('Existing rationale',''))
assert.equal(toSearchQuestions('deck/oic_nw_c1.csv.enc',reconciledMedia.text)[0].explanation,'Existing rationale')
assert.deepEqual(toSearchQuestions('deck/oic_nw_c1.csv.enc',reconciledMedia.text)[0].imageAttachments,[imageRef],
  'explanation reconciliation must preserve image metadata')

const gmdssPath='gmdss/c1_part1.csv.enc'
const gmdssHeader='Question,Choice,Option1,Option2,Option3,Option4,Option5,Option6,Explanation,Answer'
const gmdssRow='Which signal?,Choice,Port,Starboard,Ahead,Astern,Stop,Go,Rationale,A'
const gmdssBefore='Synthetic bank\nNotes\n\n'+gmdssHeader+',HYPERION_MEDIA\n'+gmdssRow+','+encodeCell(JSON.stringify([imageRef]))
assert.equal(toSearchQuestions(gmdssPath,gmdssBefore)[0].imageAttachments.length,1)
assert.throws(()=>validateQuestionChanges(gmdssPath,gmdssBefore,gmdssHeader+'\n'+gmdssRow),/HYPERION_MEDIA/)
assert.doesNotThrow(()=>validateQuestionChanges(gmdssPath,gmdssBefore,gmdssBefore))
assert.doesNotThrow(()=>validateQuestionChanges(gmdssPath,gmdssBefore,gmdssHeader+',HYPERION_MEDIA\n'+gmdssRow+','))

const c1='deck/oic_nw_c1.csv.enc'
const legacyLayout = 'No,Question,A,B,C,D,Ans,,HYPERION_STATUS'
for (const suffix of [',HYPERION_STATUS', ',Explanation', ',Unknown metadata']) {
  const ambiguous = legacyLayout + suffix + '\n1,Q?,One,Two,Three,Four,A,Reason,RETIRED,extra'
  assert.throws(() => reconcileC1Explanations(ambiguous, ambiguous, c1), /layout|column/i,
    'An unnamed explanation does not allow duplicate or unknown columns')
}

const header='No,Question,A,B,C,D,Ans,Explanation'
const row=(number,question,answer,explanation,options=['North','South','East','West'])=>
  [number,question,...options,answer,explanation].map(value=>String(value).includes(',')?'"'+String(value).replace(/"/g,'""')+'"':value).join(',')
const oldC1=[header,
  row(1,'What is the compass error?', 'A', 'Compare true and compass bearings.'),
  row(2,'Which chart symbol means safe water?', 'B', 'Read the official chart legend.'),
  row(3,'When is the ETA?', 'A', 'Calculate distance divided by speed.'),
  row(4,'What is leeway?', 'C', 'Leeway is caused by wind.')
].join('\n')
const newC1=[header,
  row(1,'What is the compass error?', 'A', ''), // identical: keep old explanation
  row(2,'Which chart symbol means safe water!', 'B', 'Read the official chart legend.'), // punctuation changed
  row(3,'When is the ETA?', 'B', 'Calculate distance divided by speed.'), // keyed answer changed
  row(4,'What is leeway?', 'C', 'Wind pushes the vessel sideways.') // newly written explanation
].join('\n')
const checked=reconcileC1Explanations(oldC1,newC1)
const explanations=toSearchQuestions(c1,checked.text).map(q=>q.explanation)
assert.equal(checked.preserved,1)
assert.equal(checked.cleared,2)
assert.deepEqual(explanations,[
 'Compare true and compass bearings.', '', '', 'Wind pushes the vessel sideways.'
])
const keys=toSearchQuestions(c1,checked.text).map(q=>q.correctAnswerIndex)
assert.deepEqual(keys,[0,1,1,2],'reconciliation must never change keyed answers')
const originals=toSearchQuestions(c1,newC1)
const reconciled=toSearchQuestions(c1,checked.text)
assert.deepEqual(reconciled.map(q=>[q.questionText,q.options,q.correctAnswerIndex]),originals.map(q=>[q.questionText,q.options,q.correctAnswerIndex]),'question content and answer keys must be untouched')
const changedOptions=[header,row(1,'What is the compass error?','A','Compare true and compass bearings.',['North','South','Southeast','West']),...newC1.split('\n').slice(2)].join('\n')
assert.equal(toSearchQuestions(c1,reconcileC1Explanations(oldC1,changedOptions).text)[0].explanation,'','changed choices must never retain a copied old explanation')
assert.equal(reconcileC1Explanations(oldC1,oldC1).preserved,0,'explicit unchanged explanations stay untouched')
const c2='deck/oic_nw_c2.csv.enc'
const checkedC2=reconcileC1Explanations(oldC1,newC1,c2)
assert.deepEqual(toSearchQuestions(c2,checkedC2.text).map(q=>q.explanation),[
 'Compare true and compass bearings.', '', '', 'Wind pushes the vessel sideways.'
], 'C2 must preserve only exact matching slots and clear copied stale explanations')
assert.deepEqual(toSearchQuestions(c2,checkedC2.text).map(q=>q.correctAnswerIndex),[0,1,1,2])

console.log('PASS: question positions and C1 explanations are preserved; accidental image removal and malformed media are rejected; explicit image removal and legacy banks remain supported.')

// Blank stems with answer labels still identify distinct scans by their prompt media.
const scannedCsv=(refs)=>'No,Question,A,B,C,D,Ans,Explanation,HYPERION_MEDIA\n'+refs.map((ref,index)=>`${index+1},,A,B,C,D,A,,${encodeCell(JSON.stringify([ref]))}`).join('\n')
const otherScan={...imageRef,sha256:'b'.repeat(64)}
const scans=scannedCsv([imageRef,otherScan])
assert.equal(validateQuestionChanges(path,scans,scans).changed,0)
assert.throws(()=>validateQuestionChanges(path,scans,scannedCsv([otherScan,imageRef])),/reorder|position/i,
  'different image-only questions must not be silently swapped')
assert.equal(validateQuestionChanges(path,scans,scannedCsv([{...imageRef,sha256:'c'.repeat(64)},otherScan])).changed,1,
  'correcting a single diagram in place remains supported')

for (const deckPath of [c1,c2,'deck/oic_nw_c3.csv.enc','deck/oic_nw_c4.csv.enc']) {
  const legacyHeader='No,Question,A,B,C,D,Ans\n'
  const legacyOld=legacyHeader+'1,Legacy?,One,Two,Three,Four,A,Existing legacy explanation'
  const legacyUpload=legacyHeader+'1,Legacy?,One,Two,Three,Four,A'
  assert.equal(toSearchQuestions(deckPath,reconcileC1Explanations(legacyOld,legacyUpload,deckPath).text)[0].explanation,'Existing legacy explanation')
  for (const extra of ['HYPERION_MEDIA','HYPERION_STATUS']) {
    const value=extra==='HYPERION_MEDIA'?encodeCell(JSON.stringify([imageRef])):'RETIRED'
    const input=`No,Question,A,B,C,D,Ans,${extra}\n1,Original?,One,Two,Three,Four,A,${value}`
    const upload=input.replace('Original?','Corrected?')
    const result=reconcileC1Explanations(input,upload,deckPath)
    const parsed=toSearchQuestions(deckPath,result.text)[0]
    assert.match(result.text,/Ans,Explanation,HYPERION_/,'metadata must be shifted behind an explanation column')
    assert.equal(parsed.explanation,'')
    if(extra==='HYPERION_MEDIA') assert.deepEqual(parsed.imageAttachments,[imageRef])
    else assert.equal(parsed.isRetired,true)
    assert.doesNotThrow(()=>validateQuestionChanges(deckPath,input,result.text))
  }
  const both=`No,Question,A,B,C,D,Ans,HYPERION_STATUS,HYPERION_MEDIA\n1,Original?,One,Two,Three,Four,A,RETIRED,${encodeCell(JSON.stringify([imageRef]))}`
  const bothResult=reconcileC1Explanations(both,both.replace('Original?','Corrected?'),deckPath)
  assert.equal(toSearchQuestions(deckPath,bothResult.text)[0].isRetired,true)
  assert.deepEqual(toSearchQuestions(deckPath,bothResult.text)[0].imageAttachments,[imageRef])
  const headerWithMedia='No,Question,A,B,C,D,Ans,Explanation,HYPERION_MEDIA\n'
  const imageRow=(prompt,explanation,ref)=>`1,${prompt},One,Two,Three,Four,A,${explanation},${encodeCell(JSON.stringify([ref]))}`
  const blankOld=headerWithMedia+imageRow('','Old explanation',imageRef)
  const blankSame=headerWithMedia+imageRow('','',imageRef)
  assert.equal(toSearchQuestions(deckPath,reconcileC1Explanations(blankOld,blankSame,deckPath).text)[0].explanation,'Old explanation')
  const blankChanged=headerWithMedia+imageRow('','Old explanation',otherScan)
  const changedResult=reconcileC1Explanations(blankOld,blankChanged,deckPath)
  assert.equal(toSearchQuestions(deckPath,changedResult.text)[0].explanation,'')
  assert.deepEqual(toSearchQuestions(deckPath,changedResult.text)[0].imageAttachments,[otherScan])
  const textOld=headerWithMedia+imageRow('What is shown?','Old explanation',imageRef)
  const textChanged=headerWithMedia+imageRow('What is shown?','',otherScan)
  assert.equal(toSearchQuestions(deckPath,reconcileC1Explanations(textOld,textChanged,deckPath).text)[0].explanation,'')
  const copiedTextChanged=headerWithMedia+imageRow('What is shown?','Old explanation',otherScan)
  assert.equal(toSearchQuestions(deckPath,reconcileC1Explanations(textOld,copiedTextChanged,deckPath).text)[0].explanation,'')
  assert.throws(()=>reconcileC1Explanations('No,Question,A,B,C,D,Ans,Unknown\n1,Q?,One,Two,Three,Four,A,x',
    'No,Question,A,B,C,D,Ans,Unknown\n1,Q?,One,Two,Three,Four,A,x',deckPath),/layout|column/i)
}

// C3 legacy malformed answer rows contain shifted choices in the eighth cell.
// Their positions still count, but those cells must never enter reconciliation.
const c3='deck/oic_nw_c3.csv.enc'
const malformedC3Rows=[
  '297,Legacy radar scan?,North,South,East,West,shifted answer,shifted eighth cell,extra field,A',
  '428,Legacy radar plot?,North,South,East,West,,shifted eighth cell,extra field,B'
]
const oldC3=[header,row(1,'Valid radar question?','A','Valid radar rationale'),...malformedC3Rows,row(429,'Last radar question?','4','Last radar rationale')].join('\n')
const uploadedC3=[header,row(1,'Valid radar question?','A',''),...malformedC3Rows,row(429,'Last radar question?','4','')].join('\n')
const preservedC3=reconcileC1Explanations(oldC3,uploadedC3,c3)
assert.equal(preservedC3.preserved,2)
assert.equal(preservedC3.cleared,0)
assert.deepEqual(preservedC3.text.split(/\r?\n/).slice(2,4),malformedC3Rows,'Explanation-only publication leaves both malformed raw rows intact')
for(const [oldAnswer,newAnswer] of [['bad','bad'],['bad','A'],['A','bad'],['',''],['5','5']]) {
  const before=header+'\n'+row(1,'Radar? ',oldAnswer,'Shifted legacy cell')
  const omitted=header+'\n'+row(1,'Radar? ',newAnswer,'')
  assert.equal(reconcileC1Explanations(before,omitted,c3).preserved,0,'C3 never inherits an eighth cell when either answer key is invalid')
  const changed=header+'\n'+row(1,'Changed radar?',newAnswer,'Shifted legacy cell')
  assert.equal(reconcileC1Explanations(before,changed,c3).text,changed,'C3 never clears an eighth cell when either answer key is invalid')
}
const emptyChoiceBefore=header+'\n'+row(1,'Radar?','B','Shifted cell',['North','','East','West'])
const emptyChoiceUpload=emptyChoiceBefore.replace('Shifted cell','')
assert.equal(reconcileC1Explanations(emptyChoiceBefore,emptyChoiceUpload,c3).preserved,0,'C3 answer must point to a populated choice')
console.log('PASS: C3 valid explanations reconcile without interpreting malformed legacy answer rows.')

const c5 = 'deck/oic_nw_c5.csv.enc'
const shortLegacyRow = '117,Incomplete legacy question?,Port,Starboard,Ahead,A'
const c5Before = [
  'No,Question,A,B,C,D,Ans,Explanation',
  '116,Valid question?,Port,Starboard,Ahead,Astern,A,Existing explanation',
  shortLegacyRow
].join('\n')
const c5Upload = [
  'No,Question,A,B,C,D,Ans,HYPERION_STATUS',
  '116,Valid question?,Port,Starboard,Ahead,Astern,A,RETIRED',
  shortLegacyRow
].join('\n')
const c5Result = reconcileC1Explanations(c5Before, c5Upload, c5)
assert.equal(c5Result.preserved, 1)
assert.equal(c5Result.text.split(/\r?\n/).at(-1), shortLegacyRow)
assert.equal(toSearchQuestions(c5, c5Result.text).length, 1)

const c7 = 'deck/oic_nw_c7.csv.enc'
const numberedDeckHeader = 'No,Question,A,B,C,D,Ans,Explanation'
const numberedDeckRows = [
  '1,First question?,Port,Starboard,Ahead,Astern,A,First rationale',
  '1,Duplicate slot?,Port,Starboard,Ahead,Astern,B,',
  '534,Outside the numbered range?,Port,Starboard,Ahead,Astern,D,',
  '2,Second question?,Port,Starboard,Ahead,Astern,C,Second rationale'
]
const numberedDeckBefore = [numberedDeckHeader, ...numberedDeckRows].join('\n')
const numberedDeckUpload = numberedDeckBefore.replace('First rationale', '').replace('Second rationale', '')
const numberedDeckResult = reconcileC1Explanations(numberedDeckBefore, numberedDeckUpload, c7)
assert.equal(numberedDeckResult.preserved, 2)
assert.deepEqual(toSearchQuestions(c7, numberedDeckResult.text).map(q => q.explanation), ['First rationale', 'Second rationale'])
assert.deepEqual(numberedDeckResult.text.split(/\r?\n/).slice(2, 4), numberedDeckRows.slice(1, 3))

const c12 = 'deck/oic_nw_c12.csv.enc'
const shiftedC12Row = '57,Legacy maritime question?,Fragment one,Fragment two,Fragment three,Retain onboard,Shifted non-key,Shifted eighth cell,Other option,A'
const c12Before = [header, shiftedC12Row].join('\n')
const c12Upload = c12Before.replace('Shifted eighth cell', '')
const c12Result = reconcileC1Explanations(c12Before, c12Upload, c12)
assert.equal(c12Result.preserved, 0)
assert.equal(c12Result.text, c12Upload, 'C12 must not treat a shifted distractor as an explanation')

// GMDSS stores six choices before the explanation and answer.
const reconciliationGmdssPath = 'gmdss/c1_part1.csv.enc'
const reconciliationGmdssHeader = 'Question,Type,Option1,Option2,Option3,Option4,Option5,Option6,Explanation,Answer,Point,Section'
const gmdssRows = [
  'Radio check?,Choice,One,Two,Three,Four,Five,Six,Radio rationale,F,1,General',
  'Call priority?,Choice,One,Two,Three,Four,Five,Six,Priority rationale,E,1,General',
  'Channel use?,Choice,One,Two,Three,Four,Five,Six,Channel rationale,D,1,General',
]
const gmdssOld = [reconciliationGmdssHeader, ...gmdssRows].join('\n')
const gmdssUpload = [reconciliationGmdssHeader,
  gmdssRows[0].replace('Radio rationale', ''),
  gmdssRows[1].replace(',Five,', ',New fifth choice,'),
  gmdssRows[2].replace('Channel rationale,D', 'New rationale,E'),
].join('\n')
const gmdssResult = reconcileC1Explanations(gmdssOld, gmdssUpload, reconciliationGmdssPath)
assert.deepEqual([gmdssResult.preserved, gmdssResult.cleared], [1, 1])
assert.deepEqual(toSearchQuestions(reconciliationGmdssPath, gmdssResult.text).map(q => [q.explanation, q.correctAnswerIndex]),
  [['Radio rationale', 5], ['', 4], ['New rationale', 4]])
const gmdssMissingExplanation = [reconciliationGmdssHeader.replace(',Explanation', ''),
  ...gmdssRows.map(row => row.replace(/,[^,]+ rationale,/, ','))].join('\n')
const gmdssRestored = reconcileC1Explanations(gmdssOld, gmdssMissingExplanation, reconciliationGmdssPath)
assert.equal(gmdssRestored.preserved, 3)
assert.deepEqual(toSearchQuestions(reconciliationGmdssPath, gmdssRestored.text), toSearchQuestions(reconciliationGmdssPath, gmdssOld))

const flattened = gmdssRows.map(row => row.split(',').slice(0, 10).join(',')).join(',')
const flattenedUpload = flattened.replace('Radio rationale', '')
const flattenedResult = reconcileC1Explanations(flattened, flattenedUpload, reconciliationGmdssPath)
assert.equal(flattenedResult.text, flattened)
assert.equal(flattenedResult.preserved, 1)
console.log('PASS: GMDSS explanation protection covers six choices, changed answers, omitted columns and flattened uploads.')
