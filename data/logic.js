/**
 * logic.js - programová logika inteligentného skleníka (bez práce s DOM).
 *
 * Modul obsahuje stavový model zariadenia, validáciu vstupov, softvérovú
 * simuláciu senzorov a prácu s JSON. Je napísaný tak, aby ho bolo možné
 * spustiť v prehliadači (globálna premenná GreenhouseLogic) aj v Node.js
 * (automatizované testy).
 *
 * Všetky funkcie sú "čisté": nemenia vstupný stav, ale vracajú nový.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GreenhouseLogic = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Konštanty ----------

  /** Povolený rozsah hodnôt senzorov. */
  const LIMITS = {
    temperature: { min: 0, max: 50, unit: '°C' },
    humidity: { min: 0, max: 100, unit: '%' },
    soilMoisture: { min: 0, max: 100, unit: '%' },
    light: { min: 0, max: 100, unit: '%' },
    waterTank: { min: 0, max: 100, unit: '%' },
  };

  /** Nastaviteľné hodnoty a ich povolené rozsahy. */
  const SETTING_RANGES = {
    targetTemperature: { min: 15, max: 30, unit: '°C', label: 'Cieľová teplota' },
    soilThreshold: { min: 10, max: 60, unit: '%', label: 'Prah vlhkosti pôdy' },
    heatThreshold: { min: 2, max: 15, unit: '°C', label: 'Prah kúrenia' },
    shadeThreshold: { min: 25, max: 40, unit: '°C', label: 'Prah tienenia' },
  };

  /** Rozsah cieľovej teploty (posuvník) - max 30 °C, nad tým majú rastliny problém. */
  const TARGET_RANGE = SETTING_RANGES.targetTemperature;

  /** Ovládané zariadenia (akčné členy) a ich názvy. */
  const ACTUATORS = ['vent', 'irrigation', 'lamp', 'heater', 'shade'];
  const ACTUATOR_NAMES = {
    vent: 'Vetranie',
    irrigation: 'Zavlažovanie',
    lamp: 'Prisvetľovanie',
    heater: 'Kúrenie',
    shade: 'Tienenie',
  };

  /** Prepínače automatiky a zariadenie, ktoré daná automatika riadi. */
  const AUTO_FLAGS = ['autoMode', 'autoIrrigation', 'autoHeating', 'autoShading'];
  const AUTO_FOR_ACTUATOR = {
    vent: 'autoMode',
    irrigation: 'autoIrrigation',
    heater: 'autoHeating',
    shade: 'autoShading',
  };

  /** Simulovaný deň: dĺžka v krokoch a posun začiatku (štart je doobeda). */
  const DAY_TICKS = 120;
  const DAY_OFFSET = 15;

  /** Hysterézia automatiky (aby sa zariadenia nezapínali a nevypínali stále dookola). */
  const HYSTERESIS = 1;       // vetranie, °C
  const SOIL_HYSTERESIS = 15; // zavlažovanie, %
  const HEAT_HYSTERESIS = 2;  // kúrenie, °C
  const SHADE_HYSTERESIS = 2; // tienenie, °C

  /** Hranice upozornení. */
  const WATER_LOW = 20;   // % v zásobníku
  const FROST_ALERT = 5;  // °C
  const HEAT_ALERT = 35;  // °C

  // ---------- Pomocné funkcie ----------

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function fail(state, error) {
    return { ok: false, state: state, error: error };
  }

  function success(state) {
    return { ok: true, state: state, error: null };
  }

  /** Hlboká kópia stavu (stav je čisté JSON, takže stačí JSON). */
  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  // ---------- Stav zariadenia ----------

  /** Vytvorí počiatočný stav zariadenia. */
  function createInitialState() {
    return {
      deviceId: 'greenhouse-01',
      online: true,
      tick: 0,
      sensors: {
        temperature: 24,
        humidity: 62,
        soilMoisture: 55,
        light: 55,
        waterTank: 100,
      },
      actuators: {
        vent: false,
        irrigation: false,
        lamp: false,
        heater: false,
        shade: false,
      },
      settings: {
        autoMode: false,
        targetTemperature: 25,
        autoIrrigation: false,
        soilThreshold: 30,
        autoHeating: false,
        heatThreshold: 10,
        autoShading: false,
        shadeThreshold: 30,
      },
    };
  }

  // ---------- Príkazy (ovládanie) ----------

  /** Zapne / vypne zariadenie (vetranie, zavlažovanie, svetlo, kúrenie, tienenie). */
  function setActuator(state, name, value) {
    if (!state.online) {
      return fail(state, 'Zariadenie je nedostupné (offline).');
    }
    if (ACTUATORS.indexOf(name) === -1) {
      return fail(state, 'Neznáme zariadenie: ' + name);
    }
    if (typeof value !== 'boolean') {
      return fail(state, 'Stav zariadenia musí byť true alebo false.');
    }
    const flag = AUTO_FOR_ACTUATOR[name];
    if (flag && state.settings[flag]) {
      return fail(state, ACTUATOR_NAMES[name] + ' riadi automatika. Najprv ju vypnite.');
    }
    if (name === 'irrigation' && value && state.sensors.waterTank <= 0) {
      return fail(state, 'Zásobník vody je prázdny. Doplňte vodu.');
    }
    const next = cloneState(state);
    next.actuators[name] = value;
    return success(next);
  }

  /** Zapne / vypne jednu z automatík (autoMode, autoIrrigation, autoHeating, autoShading). */
  function setAuto(state, flag, value) {
    if (!state.online) {
      return fail(state, 'Zariadenie je nedostupné (offline).');
    }
    if (AUTO_FLAGS.indexOf(flag) === -1) {
      return fail(state, 'Neznáma automatika: ' + flag);
    }
    if (typeof value !== 'boolean') {
      return fail(state, 'Automatika musí byť true alebo false.');
    }
    const next = cloneState(state);
    next.settings[flag] = value;
    return success(applyAutoControl(next));
  }

  /** Automatické vetranie (zachované pre jednoduchosť a testy). */
  function setAutoMode(state, value) {
    return setAuto(state, 'autoMode', value);
  }

  /**
   * Overí číselnú hodnotu nastavenia. Akceptuje číslo alebo číselný reťazec
   * (napr. z textového poľa, aj s čiarkou). Vracia { ok, value, error }.
   */
  function validateSetting(key, input) {
    const range = SETTING_RANGES[key];
    if (!range) {
      return { ok: false, value: null, error: 'Neznáme nastavenie: ' + key };
    }
    if (typeof input === 'string') {
      const text = input.trim().replace(',', '.');
      if (text === '' || isNaN(Number(text))) {
        return { ok: false, value: null, error: 'Zadajte číslo.' };
      }
      input = Number(text);
    }
    if (!isFiniteNumber(input)) {
      return { ok: false, value: null, error: 'Zadajte číslo.' };
    }
    if (input < range.min || input > range.max) {
      return {
        ok: false,
        value: null,
        error: 'Hodnota musí byť v rozsahu ' + range.min + ' až ' + range.max + ' ' + range.unit + '.',
      };
    }
    return { ok: true, value: round1(input), error: null };
  }

  /** Overí cieľovú teplotu (15 až 30 °C). */
  function validateTargetTemperature(input) {
    return validateSetting('targetTemperature', input);
  }

  /** Nastaví číselné nastavenie (cieľová teplota, prahy automatiky). */
  function setSetting(state, key, input) {
    if (!state.online) {
      return fail(state, 'Zariadenie je nedostupné (offline).');
    }
    const check = validateSetting(key, input);
    if (!check.ok) {
      return fail(state, check.error);
    }
    const next = cloneState(state);
    next.settings[key] = check.value;
    return success(applyAutoControl(next));
  }

  /** Nastaví cieľovú teplotu (posuvník). */
  function setTargetTemperature(state, input) {
    return setSetting(state, 'targetTemperature', input);
  }

  /** Doplní zásobník vody na 100 %. */
  function refillWater(state) {
    if (!state.online) {
      return fail(state, 'Zariadenie je nedostupné (offline).');
    }
    const next = cloneState(state);
    next.sensors.waterTank = 100;
    return success(next);
  }

  /** Simulácia výpadku / obnovenia spojenia so zariadením. */
  function setOnline(state, value) {
    const next = cloneState(state);
    next.online = Boolean(value);
    return success(next);
  }

  // ---------- Automatika a simulácia ----------

  /** Denné svetlo 0..1 podľa kroku simulácie (0 = noc, 1 = poludnie). */
  function daylightAt(tick) {
    const phase = ((tick + DAY_OFFSET) % DAY_TICKS) / DAY_TICKS;
    return Math.max(0, Math.sin(2 * Math.PI * phase));
  }

  /** Teplota vonku: v noci 2 °C, cez deň až 24 °C. */
  function outsideTempAt(tick) {
    return 2 + 22 * daylightAt(tick);
  }

  /**
   * Automatiky (každá sa dá zapnúť samostatne):
   *  - vetranie: nad cieľovou teplotou
   *  - zavlažovanie: pod prahom vlhkosti pôdy (ak je v zásobníku voda)
   *  - kúrenie: pod prahom teploty (ochrana pred mrazom)
   *  - tienenie: nad prahom teploty
   */
  function applyAutoControl(state) {
    const next = cloneState(state);
    const s = next.settings;
    const a = next.actuators;
    const t = next.sensors.temperature;

    if (s.autoMode) {
      if (t > s.targetTemperature + HYSTERESIS) a.vent = true;
      else if (t < s.targetTemperature - HYSTERESIS) a.vent = false;
    }
    if (s.autoIrrigation) {
      if (next.sensors.soilMoisture < s.soilThreshold) a.irrigation = true;
      else if (next.sensors.soilMoisture > s.soilThreshold + SOIL_HYSTERESIS) a.irrigation = false;
    }
    // Bez vody sa zavlažovať nedá (platí aj pre ručné zapnutie)
    if (next.sensors.waterTank <= 0) a.irrigation = false;

    if (s.autoHeating) {
      if (t < s.heatThreshold) a.heater = true;
      else if (t > s.heatThreshold + HEAT_HYSTERESIS) a.heater = false;
    }
    if (s.autoShading) {
      if (t > s.shadeThreshold) a.shade = true;
      else if (t < s.shadeThreshold - SHADE_HYSTERESIS) a.shade = false;
    }
    return next;
  }

  /**
   * Jeden krok simulácie senzorov.
   * @param {object} state aktuálny stav
   * @param {function} rng generátor čísel 0..1 (kvôli testom je vymeniteľný)
   */
  function stepSimulation(state, rng) {
    rng = rng || Math.random;
    if (!state.online) {
      return state; // offline zariadenie neposiela nové hodnoty
    }
    const next = cloneState(state);
    const s = next.sensors;
    const a = next.actuators;
    const noise = function () {
      return (rng() - 0.5) * 2; // -1 .. +1
    };
    const day = daylightAt(next.tick);
    const outside = outsideTempAt(next.tick);
    const shadeFactor = a.shade ? 0.3 : 1;

    // Teplota: výmena s vonkajškom + slnko (tienenie ho zoslabí) + lampa + kúrenie - vetranie
    let dTemp = (outside - s.temperature) * 0.03 + 0.45 * day * shadeFactor + noise() * 0.15;
    if (a.lamp) dTemp += 0.2;
    if (a.heater) dTemp += 0.5;
    if (a.vent) dTemp += (outside - s.temperature) * 0.15;
    s.temperature += dTemp;

    // Vlhkosť vzduchu: návrat k 65 %, zavlažovanie zvyšuje, vetranie znižuje
    let dHum = (65 - s.humidity) * 0.05 + noise() * 0.5;
    if (a.irrigation) dHum += 1.5;
    if (a.vent) dHum -= 1.5;
    s.humidity += dHum;

    // Vlhkosť pôdy a zásobník vody: zavlažovanie spotrebúva vodu
    let dSoil = -0.4 + noise() * 0.1;
    if (a.irrigation && s.waterTank > 0) {
      dSoil += 3;
      s.waterTank -= 1.5;
    }
    s.soilMoisture += dSoil;

    // Osvetlenie: denné svetlo (tienenie ho zníži) + lampa
    const natural = 10 + 60 * day * (a.shade ? 0.6 : 1);
    const lightTarget = natural + (a.lamp ? 30 : 0);
    s.light += (lightTarget - s.light) * 0.3 + noise() * 2;

    Object.keys(LIMITS).forEach(function (key) {
      s[key] = round1(clamp(s[key], LIMITS[key].min, LIMITS[key].max));
    });
    next.tick += 1;
    return applyAutoControl(next);
  }

  /** Vyhodnotenie hodnoty senzora: 'ok' | 'low' | 'high'. */
  function evaluateSensor(name, value, state) {
    if (name === 'temperature') {
      const target = state.settings.targetTemperature;
      if (value > target + 3) return 'high';
      if (value < target - 3) return 'low';
    }
    if (name === 'humidity') {
      if (value > 85) return 'high';
      if (value < 40) return 'low';
    }
    if (name === 'soilMoisture') {
      if (value > 85) return 'high';
      if (value < 30) return 'low';
    }
    if (name === 'waterTank') {
      if (value < WATER_LOW) return 'low';
    }
    return 'ok';
  }

  /**
   * Upozornenia pre používateľa. Každé má stabilné id (kvôli logu),
   * úroveň ('warn' | 'danger') a text.
   */
  function getAlerts(state) {
    const alerts = [];
    const s = state.sensors;
    if (!state.online) {
      alerts.push({ id: 'offline', level: 'warn', text: 'Zariadenie je offline. Zobrazené hodnoty nie sú aktuálne.' });
    }
    if (s.waterTank <= 0) {
      alerts.push({ id: 'water-empty', level: 'danger', text: 'Zásobník vody je prázdny. Zavlažovanie nie je možné, doplňte vodu.' });
    } else if (s.waterTank < WATER_LOW) {
      alerts.push({ id: 'water-low', level: 'warn', text: 'Dochádza voda v zásobníku (' + s.waterTank.toFixed(1) + ' %). Doplňte vodu.' });
    }
    if (evaluateSensor('soilMoisture', s.soilMoisture, state) === 'low' && !state.actuators.irrigation) {
      alerts.push({ id: 'soil-dry', level: 'warn', text: 'Pôda je príliš suchá (' + s.soilMoisture.toFixed(1) + ' %).' });
    }
    if (s.temperature < FROST_ALERT) {
      alerts.push({ id: 'frost', level: 'danger', text: 'Hrozí mráz, teplota je ' + s.temperature.toFixed(1) + ' °C.' });
    }
    if (s.temperature > HEAT_ALERT) {
      alerts.push({ id: 'overheat', level: 'danger', text: 'Prehriatie skleníka, teplota je ' + s.temperature.toFixed(1) + ' °C.' });
    }
    return alerts;
  }

  // ---------- JSON ----------

  /** Prevedie stav na JSON text. */
  function serializeState(state, pretty) {
    return JSON.stringify(state, null, pretty ? 2 : 0);
  }

  /**
   * Overí štruktúru a hodnoty stavu. Vracia { ok, state, error }.
   */
  function validateState(obj) {
    if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
      return fail(null, 'Stav musí byť JSON objekt.');
    }
    if (typeof obj.deviceId !== 'string' || obj.deviceId === '') {
      return fail(null, 'Chýba deviceId (text).');
    }
    if (typeof obj.online !== 'boolean') {
      return fail(null, 'Pole online musí byť true alebo false.');
    }
    if (!Number.isInteger(obj.tick) || obj.tick < 0) {
      return fail(null, 'Pole tick musí byť nezáporné celé číslo.');
    }
    if (!obj.sensors || typeof obj.sensors !== 'object') {
      return fail(null, 'Chýba objekt sensors.');
    }
    const sensorKeys = Object.keys(LIMITS);
    for (let i = 0; i < sensorKeys.length; i++) {
      const key = sensorKeys[i];
      const v = obj.sensors[key];
      if (!isFiniteNumber(v)) {
        return fail(null, 'Senzor ' + key + ' musí byť číslo.');
      }
      if (v < LIMITS[key].min || v > LIMITS[key].max) {
        return fail(null, 'Senzor ' + key + ' je mimo rozsahu ' + LIMITS[key].min + ' až ' + LIMITS[key].max + '.');
      }
    }
    if (!obj.actuators || typeof obj.actuators !== 'object') {
      return fail(null, 'Chýba objekt actuators.');
    }
    for (let i = 0; i < ACTUATORS.length; i++) {
      if (typeof obj.actuators[ACTUATORS[i]] !== 'boolean') {
        return fail(null, 'Zariadenie ' + ACTUATORS[i] + ' musí byť true alebo false.');
      }
    }
    if (!obj.settings || typeof obj.settings !== 'object') {
      return fail(null, 'Chýba objekt settings.');
    }
    const settings = {};
    for (let i = 0; i < AUTO_FLAGS.length; i++) {
      if (typeof obj.settings[AUTO_FLAGS[i]] !== 'boolean') {
        return fail(null, 'Pole ' + AUTO_FLAGS[i] + ' musí byť true alebo false.');
      }
      settings[AUTO_FLAGS[i]] = obj.settings[AUTO_FLAGS[i]];
    }
    const settingKeys = Object.keys(SETTING_RANGES);
    for (let i = 0; i < settingKeys.length; i++) {
      const key = settingKeys[i];
      const check = validateSetting(key, obj.settings[key]);
      if (!check.ok || typeof obj.settings[key] !== 'number') {
        return fail(null, 'Neplatné nastavenie ' + key + ': ' + (check.error || 'musí byť číslo.'));
      }
      settings[key] = check.value;
    }
    // Do výsledku kopírujeme len známe polia
    const clean = {
      deviceId: obj.deviceId,
      online: obj.online,
      tick: obj.tick,
      sensors: {},
      actuators: {},
      settings: settings,
    };
    sensorKeys.forEach(function (k) { clean.sensors[k] = obj.sensors[k]; });
    ACTUATORS.forEach(function (k) { clean.actuators[k] = obj.actuators[k]; });
    return success(clean);
  }

  /** Spracuje JSON text (napr. z textového poľa alebo zo zariadenia). */
  function parseState(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return fail(null, 'Neplatný JSON: ' + e.message);
    }
    return validateState(data);
  }

  return {
    LIMITS: LIMITS,
    SETTING_RANGES: SETTING_RANGES,
    TARGET_RANGE: TARGET_RANGE,
    ACTUATORS: ACTUATORS,
    ACTUATOR_NAMES: ACTUATOR_NAMES,
    AUTO_FLAGS: AUTO_FLAGS,
    AUTO_FOR_ACTUATOR: AUTO_FOR_ACTUATOR,
    createInitialState: createInitialState,
    setActuator: setActuator,
    setAuto: setAuto,
    setAutoMode: setAutoMode,
    setSetting: setSetting,
    setTargetTemperature: setTargetTemperature,
    setOnline: setOnline,
    refillWater: refillWater,
    validateSetting: validateSetting,
    validateTargetTemperature: validateTargetTemperature,
    applyAutoControl: applyAutoControl,
    stepSimulation: stepSimulation,
    daylightAt: daylightAt,
    outsideTempAt: outsideTempAt,
    evaluateSensor: evaluateSensor,
    getAlerts: getAlerts,
    serializeState: serializeState,
    parseState: parseState,
    validateState: validateState,
  };
});
