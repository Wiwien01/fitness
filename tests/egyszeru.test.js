
// Futtatás:  node tests/egyszeru.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// 1. LÉPÉS: betöltjük a kalóriaszámítót a script.js-ből
//    (ez a 3 sor minden alkalommal ugyanez, nem kell érteni)
const window = {};
vm.runInNewContext(fs.readFileSync('script.js', 'utf8').split('window.FitShared')[0], { window });
const FitCalc = window.FitCalc;

// 2. LÉPÉS: a teszt maga
test('30 éves, 78 kg-os, 180 cm-es férfi alapanyagcseréje 1760', () => {
  // megadjuk az adatokat...
  const eredmeny = FitCalc.compute({
    weight: 78, height: 180, age: 30, sex: 'male',
    goal: 'Általános fittség', targetWeight: 78, workoutGoal: 3
  });

  // ...és megmondjuk, minek kell kijönnie. Ha más jön ki, a teszt piros.
  assert.equal(eredmeny.bmr, 1760);
});
