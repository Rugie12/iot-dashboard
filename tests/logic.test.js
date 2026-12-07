/**
 * Automatizované testy programovej logiky (Node.js vstavaný test runner).
 * Spustenie: make test   (alebo: node --test tests/logic.test.js)
 */
const test = require('node:test');
const assert = require('node:assert');
const L = require('../data/logic.js');

/** Deterministický "náhodný" generátor pre opakovateľné testy. */
const constantRng = (value) => () => value;

test('1. Zapnutie a vypnutie zariadenia mení stav', () => {
  let state = L.createInitialState();
  let result = L.setActuator(state, 'irrigation', true);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.state.actuators.irrigation, true);
  // pôvodný stav sa nesmie zmeniť
  assert.strictEqual(state.actuators.irrigation, false);

  result = L.setActuator(result.state, 'irrigation', false);
  assert.strictEqual(result.state.actuators.irrigation, false);
});

test('2. Platná cieľová teplota sa nastaví (aj z textu s čiarkou)', () => {
  const state = L.createInitialState();
  assert.strictEqual(L.setTargetTemperature(state, 28).state.settings.targetTemperature, 28);
  assert.strictEqual(L.setTargetTemperature(state, '22,5').state.settings.targetTemperature, 22.5);
});

test('3. Neplatné vstupy sú odmietnuté a stav sa nezmení', () => {
  const state = L.createInitialState();
  const bad = [100, 31, 14.9, 5, -3, 'abc', '', null, undefined, NaN, Infinity];
  bad.forEach((value) => {
    const result = L.setTargetTemperature(state, value);
    assert.strictEqual(result.ok, false, 'hodnota ' + String(value) + ' mala byť odmietnutá');
    assert.strictEqual(result.state.settings.targetTemperature, 25);
  });
  // neplatný názov zariadenia a neplatný typ stavu
  assert.strictEqual(L.setActuator(state, 'rocket', true).ok, false);
  assert.strictEqual(L.setActuator(state, 'lamp', 'yes').ok, false);
});

test('4. Hodnoty senzorov ostávajú v povolenom rozsahu', () => {
  let state = L.createInitialState();
  state = L.setActuator(state, 'irrigation', true).state;
  state = L.setActuator(state, 'lamp', true).state;
  for (let i = 0; i < 500; i++) {
    state = L.stepSimulation(state); // Math.random
    Object.keys(L.LIMITS).forEach((key) => {
      assert.ok(state.sensors[key] >= L.LIMITS[key].min, key + ' pod minimom');
      assert.ok(state.sensors[key] <= L.LIMITS[key].max, key + ' nad maximom');
    });
  }
  assert.strictEqual(state.tick, 500);
});

test('5. Zavlažovanie zvyšuje a bez neho klesá vlhkosť pôdy', () => {
  const start = L.createInitialState();
  const dry = L.stepSimulation(start, constantRng(0.5));
  assert.ok(dry.sensors.soilMoisture < start.sensors.soilMoisture);

  const watering = L.setActuator(start, 'irrigation', true).state;
  const wet = L.stepSimulation(watering, constantRng(0.5));
  assert.ok(wet.sensors.soilMoisture > start.sensors.soilMoisture);
});

test('6. Automatický režim zapne vetranie pri vysokej teplote', () => {
  let state = L.createInitialState();
  state.sensors.temperature = 32;
  state = L.setAutoMode(state, true).state;
  assert.strictEqual(state.actuators.vent, true);

  // ručné vypnutie vetrania je v automatickom režime zakázané
  assert.strictEqual(L.setActuator(state, 'vent', false).ok, false);

  // po ochladení sa vetranie vypne
  state.sensors.temperature = 20;
  state = L.applyAutoControl(state);
  assert.strictEqual(state.actuators.vent, false);
});

test('7. Stav sa dá previesť na JSON a späť', () => {
  const state = L.stepSimulation(L.createInitialState(), constantRng(0.5));
  const text = L.serializeState(state);
  const parsed = L.parseState(text);
  assert.strictEqual(parsed.ok, true);
  assert.deepStrictEqual(parsed.state, state);
});

test('8. Neplatný JSON a neplatná štruktúra sú odmietnuté', () => {
  assert.strictEqual(L.parseState('{ toto nie je json').ok, false);
  assert.strictEqual(L.parseState('[]').ok, false);
  assert.strictEqual(L.parseState('{}').ok, false);

  const state = L.createInitialState();
  state.sensors.humidity = 250; // mimo rozsahu
  assert.strictEqual(L.parseState(JSON.stringify(state)).ok, false);

  const wrongType = L.createInitialState();
  wrongType.actuators.vent = 'on'; // nie je boolean
  assert.strictEqual(L.parseState(JSON.stringify(wrongType)).ok, false);
});

test('9. Nedostupné zariadenie odmieta príkazy a neposiela nové dáta', () => {
  let state = L.setOnline(L.createInitialState(), false).state;
  assert.strictEqual(state.online, false);
  assert.strictEqual(L.setActuator(state, 'lamp', true).ok, false);
  assert.strictEqual(L.setTargetTemperature(state, 20).ok, false);
  assert.strictEqual(L.setAutoMode(state, true).ok, false);

  const after = L.stepSimulation(state, constantRng(0.9));
  assert.deepStrictEqual(after.sensors, state.sensors);

  state = L.setOnline(state, true).state;
  assert.strictEqual(L.setActuator(state, 'lamp', true).ok, true);
});

test('10. Vyhodnotenie senzorov (nízka / vysoká / OK)', () => {
  const state = L.createInitialState();
  assert.strictEqual(L.evaluateSensor('soilMoisture', 10, state), 'low');
  assert.strictEqual(L.evaluateSensor('soilMoisture', 55, state), 'ok');
  assert.strictEqual(L.evaluateSensor('temperature', 33, state), 'high');
});

test('11. Cieľová teplota má maximum 30 °C', () => {
  const state = L.createInitialState();
  assert.strictEqual(L.setTargetTemperature(state, 30).ok, true);
  assert.strictEqual(L.setTargetTemperature(state, 30.5).ok, false);
  assert.strictEqual(L.TARGET_RANGE.max, 30);
});

test('12. Automatické zavlažovanie sa zapne pod prahom a vypne nad ním', () => {
  let state = L.createInitialState();
  state.sensors.soilMoisture = 20;
  state = L.setAuto(state, 'autoIrrigation', true).state;
  assert.strictEqual(state.actuators.irrigation, true);

  // počas automatiky sa zavlažovanie ručne neovláda
  assert.strictEqual(L.setActuator(state, 'irrigation', false).ok, false);

  state.sensors.soilMoisture = 60; // nad prahom 30 + hysteréza 15
  state = L.applyAutoControl(state);
  assert.strictEqual(state.actuators.irrigation, false);
});

test('13. Prah automatického zavlažovania sa dá meniť a neplatný sa odmietne', () => {
  const state = L.createInitialState();
  assert.strictEqual(L.setSetting(state, 'soilThreshold', 45).state.settings.soilThreshold, 45);
  assert.strictEqual(L.setSetting(state, 'soilThreshold', 5).ok, false);
  assert.strictEqual(L.setSetting(state, 'soilThreshold', 'xyz').ok, false);
  assert.strictEqual(L.setSetting(state, 'neexistuje', 20).ok, false);
});

test('14. Prázdny zásobník zastaví zavlažovanie a spustí upozornenie', () => {
  let state = L.createInitialState();
  state.sensors.waterTank = 0;
  assert.strictEqual(L.setActuator(state, 'irrigation', true).ok, false);
  const alerts = L.getAlerts(state).map((a) => a.id);
  assert.ok(alerts.includes('water-empty'));

  // automatika nezapne zavlažovanie bez vody
  state.sensors.soilMoisture = 10;
  state = L.setAuto(state, 'autoIrrigation', true).state;
  assert.strictEqual(state.actuators.irrigation, false);

  // po doplnení vody upozornenie zmizne
  state = L.refillWater(state).state;
  assert.strictEqual(state.sensors.waterTank, 100);
  assert.ok(!L.getAlerts(state).some((a) => a.id.startsWith('water')));
});

test('15. Zavlažovanie spotrebúva vodu zo zásobníka a pri 20 % upozorní', () => {
  let state = L.createInitialState();
  state.sensors.waterTank = 21;
  state = L.setActuator(state, 'irrigation', true).state;
  state = L.stepSimulation(state, constantRng(0.5));
  assert.ok(state.sensors.waterTank < 21);
  assert.ok(L.getAlerts(state).some((a) => a.id === 'water-low'));
});

test('16. Kúrenie proti mrazu sa zapne pod prahom a vypne nad ním', () => {
  let state = L.createInitialState();
  state.sensors.temperature = 8;
  state = L.setAuto(state, 'autoHeating', true).state;
  assert.strictEqual(state.actuators.heater, true);
  assert.strictEqual(L.setActuator(state, 'heater', false).ok, false);

  state.sensors.temperature = 13; // nad 10 + hysteréza 2
  state = L.applyAutoControl(state);
  assert.strictEqual(state.actuators.heater, false);
});

test('17. Zapnuté kúrenie zvyšuje teplotu', () => {
  const start = L.createInitialState();
  const off = L.stepSimulation(start, constantRng(0.5));
  const on = L.stepSimulation(L.setActuator(start, 'heater', true).state, constantRng(0.5));
  assert.ok(on.sensors.temperature > off.sensors.temperature);
});

test('18. Tienenie sa zapne nad prahom a znižuje ohrev slnkom', () => {
  let state = L.createInitialState();
  state.sensors.temperature = 33;
  state = L.setAuto(state, 'autoShading', true).state;
  assert.strictEqual(state.actuators.shade, true);

  state.sensors.temperature = 27; // pod 30 - hysteréza 2
  assert.strictEqual(L.applyAutoControl(state).actuators.shade, false);

  const open = L.createInitialState();
  const shaded = L.setActuator(open, 'shade', true).state;
  const a = L.stepSimulation(open, constantRng(0.5));
  const b = L.stepSimulation(shaded, constantRng(0.5));
  assert.ok(b.sensors.temperature < a.sensors.temperature);
});

test('19. Upozornenia na mráz a prehriatie', () => {
  const state = L.createInitialState();
  state.sensors.temperature = 3;
  assert.ok(L.getAlerts(state).some((a) => a.id === 'frost'));
  state.sensors.temperature = 38;
  assert.ok(L.getAlerts(state).some((a) => a.id === 'overheat'));
  state.sensors.temperature = 24;
  assert.strictEqual(L.getAlerts(state).length, 0);
});

test('20. Simulácia so všetkými automatikami drží hodnoty v rozsahu', () => {
  let state = L.createInitialState();
  L.AUTO_FLAGS.forEach((flag) => { state = L.setAuto(state, flag, true).state; });
  for (let i = 0; i < 600; i++) {
    state = L.stepSimulation(state);
    Object.keys(L.LIMITS).forEach((key) => {
      assert.ok(state.sensors[key] >= L.LIMITS[key].min && state.sensors[key] <= L.LIMITS[key].max);
    });
  }
  assert.ok(L.parseState(L.serializeState(state)).ok);
});
