/**
 * app.js - prepojenie používateľského rozhrania s logikou (logic.js).
 *
 * Aktuálne beží zariadenie ako softvérová simulácia v prehliadači.
 * Pri nasadení na ESP8266 sa vymení len blok "Komunikácia so zariadením"
 * (fetch na /api/state a /api/command).
 */
(function () {
  'use strict';

  var L = window.GreenhouseLogic;

  // ---------- Nastavenia ----------
  var TICK_MS = 2000;       // perióda simulácie
  var HISTORY_LENGTH = 30;  // počet bodov v grafe
  var LOG_LENGTH = 8;       // počet riadkov v logu
  var THEME_KEY = 'dashboard-theme';

  // ---------- Stav aplikácie ----------
  var state = L.createInitialState();
  var history = [state.sensors.temperature];
  var knownAlerts = {};     // id upozornení, ktoré už boli zapísané do logu

  // ---------- Pomocné funkcie DOM ----------
  function $(selector) {
    return document.querySelector(selector);
  }

  var el = {
    deviceId: $('#device-id'),
    badge: $('#conn-badge'),
    tick: $('#tick-info'),
    message: $('#message'),
    alerts: $('#alerts'),
    jsonView: $('#json-view'),
    jsonInput: $('#json-input'),
    jsonError: $('#json-error'),
    jsonLoad: $('#json-load'),
    jsonCopy: $('#json-copy'),
    offlineBtn: $('#offline-btn'),
    refillBtn: $('#refill-btn'),
    themeBtn: $('#theme-btn'),
    log: $('#log'),
    sparkLine: $('#spark-line'),
    sparkTarget: $('#spark-target'),
  };

  // ---------- Tmavý / svetlý režim ----------
  function readStoredTheme() {
    try {
      return window.localStorage.getItem(THEME_KEY);
    } catch (e) {
      return null; // úložisko nemusí byť dostupné
    }
  }

  function storeTheme(theme) {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch (e) {
      /* nevadí, nastavenie sa jednoducho nezapamätá */
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var dark = theme === 'dark';
    el.themeBtn.textContent = dark ? '☀️ Svetlý režim' : '🌙 Tmavý režim';
    el.themeBtn.setAttribute('aria-pressed', String(dark));
  }

  function initTheme() {
    var saved = readStoredTheme();
    var systemDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (systemDark ? 'dark' : 'light'));
  }

  el.themeBtn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storeTheme(next);
  });

  // ---------- Komunikácia so zariadením (simulácia) ----------
  // Na ESP8266 by tu bolo napr.:
  //   fetch('/api/state').then(function (r) { return r.text(); }) -> L.parseState(text)
  //   fetch('/api/command', { method: 'POST', body: JSON.stringify(cmd) })
  function readDevice() {
    state = L.stepSimulation(state);
    history.push(state.sensors.temperature);
    if (history.length > HISTORY_LENGTH) history.shift();
  }

  // ---------- Log a hlásenia ----------
  function addLog(text) {
    var li = document.createElement('li');
    var time = document.createElement('time');
    time.textContent = new Date().toLocaleTimeString('sk-SK');
    li.appendChild(time);
    li.appendChild(document.createTextNode(text));
    el.log.insertBefore(li, el.log.firstChild);
    while (el.log.children.length > LOG_LENGTH) {
      el.log.removeChild(el.log.lastChild);
    }
  }

  function showMessage(text, isError) {
    el.message.textContent = text;
    el.message.className = isError ? 'message error-msg' : 'message';
  }

  /** Spracuje výsledok príkazu: pri úspechu uloží stav, pri chybe zobrazí hlásenie. */
  function applyResult(result, okText) {
    if (result.ok) {
      state = result.state;
      showMessage(okText, false);
      addLog(okText);
    } else {
      showMessage(result.error, true);
      addLog('Chyba: ' + result.error);
    }
    render();
    return result.ok;
  }

  // ---------- Vykresľovanie ----------
  var SENSOR_KEYS = ['temperature', 'humidity', 'soilMoisture', 'light', 'waterTank'];
  var CHIP_TEXT = { ok: 'OK', low: 'Nízka', high: 'Vysoká' };

  function renderSensors() {
    SENSOR_KEYS.forEach(function (key) {
      var card = $('[data-sensor="' + key + '"]');
      var value = state.sensors[key];
      var limits = L.LIMITS[key];
      var level = L.evaluateSensor(key, value, state);
      var percent = ((value - limits.min) / (limits.max - limits.min)) * 100;

      card.querySelector('[data-value]').textContent = value.toFixed(1);
      card.querySelector('[data-fill]').style.width = percent + '%';
      var chip = card.querySelector('[data-chip]');
      chip.textContent = CHIP_TEXT[level];
      chip.className = 'chip ' + level;
      card.className = 'card sensor ' + level + (state.online ? '' : ' stale');
    });
  }

  function renderControls() {
    L.ACTUATORS.forEach(function (name) {
      var button = $('[data-actuator="' + name + '"]');
      var on = state.actuators[name];
      var flag = L.AUTO_FOR_ACTUATOR[name];
      var lockedByAuto = Boolean(flag && state.settings[flag]);
      button.setAttribute('aria-checked', String(on));
      button.disabled = !state.online || lockedByAuto;
      $('#' + name + '-state').textContent =
        (on ? 'Zapnuté' : 'Vypnuté') + (lockedByAuto ? ' · riadi automatika' : '');
    });

    L.AUTO_FLAGS.forEach(function (flag) {
      var button = $('[data-auto="' + flag + '"]');
      button.setAttribute('aria-checked', String(state.settings[flag]));
      button.disabled = !state.online;
    });

    // Textové polia aj posuvníky všetkých nastavení
    document.querySelectorAll('input[data-setting]').forEach(function (input) {
      var key = input.getAttribute('data-setting');
      input.disabled = !state.online;
      // Počas písania nemeníme obsah textového poľa
      var typing = input.type === 'text' && (document.activeElement === input || input.classList.contains('invalid'));
      if (!typing) {
        input.value = state.settings[key];
      }
    });
    el.refillBtn.disabled = !state.online;
  }

  function renderAlerts() {
    var alerts = L.getAlerts(state);
    el.alerts.textContent = '';
    alerts.forEach(function (alert) {
      var div = document.createElement('div');
      div.className = 'alert ' + alert.level;
      div.textContent = (alert.level === 'danger' ? '⛔ ' : '⚠️ ') + alert.text;
      el.alerts.appendChild(div);
      if (!knownAlerts[alert.id]) {
        knownAlerts[alert.id] = true;
        addLog('Upozornenie: ' + alert.text);
      }
    });
    // Zrušené upozornenia sa môžu neskôr zapísať znova
    Object.keys(knownAlerts).forEach(function (id) {
      if (!alerts.some(function (a) { return a.id === id; })) delete knownAlerts[id];
    });
    el.alerts.hidden = alerts.length === 0;
  }

  function renderChart() {
    var target = state.settings.targetTemperature;
    var min = Math.min.apply(null, history.concat(target)) - 1;
    var max = Math.max.apply(null, history.concat(target)) + 1;
    var toY = function (v) { return 85 - ((v - min) / (max - min)) * 80; };
    var step = 300 / (HISTORY_LENGTH - 1);
    var points = history.map(function (v, i) {
      return (i * step).toFixed(1) + ',' + toY(v).toFixed(1);
    });
    el.sparkLine.setAttribute('points', points.join(' '));
    var ty = toY(target).toFixed(1);
    el.sparkTarget.setAttribute('y1', ty);
    el.sparkTarget.setAttribute('y2', ty);
  }

  function render() {
    el.deviceId.textContent = state.deviceId;
    el.tick.textContent = 'krok ' + state.tick;
    el.badge.textContent = state.online ? 'Online' : 'Offline';
    el.badge.className = 'badge ' + (state.online ? 'badge-online' : 'badge-offline');
    el.offlineBtn.textContent = state.online
      ? 'Simulovať výpadok zariadenia'
      : 'Obnoviť spojenie so zariadením';
    renderSensors();
    renderControls();
    renderAlerts();
    renderChart();
    el.jsonView.textContent = L.serializeState(state, true);
  }

  // ---------- Obsluha udalostí ----------

  // Ručné zapnutie / vypnutie zariadení
  document.querySelectorAll('[data-actuator]').forEach(function (button) {
    button.addEventListener('click', function () {
      var name = button.getAttribute('data-actuator');
      var next = !state.actuators[name];
      applyResult(
        L.setActuator(state, name, next),
        L.ACTUATOR_NAMES[name] + (next ? ' zapnuté.' : ' vypnuté.')
      );
    });
  });

  // Prepínače automatiky
  document.querySelectorAll('[data-auto]').forEach(function (button) {
    button.addEventListener('click', function () {
      var flag = button.getAttribute('data-auto');
      var next = !state.settings[flag];
      applyResult(
        L.setAuto(state, flag, next),
        button.getAttribute('aria-label') + (next ? ' zapnuté.' : ' vypnuté.')
      );
    });
  });

  // Textové polia s číselnými nastaveniami (cieľová teplota a prahy)
  document.querySelectorAll('input[type="text"][data-setting]').forEach(function (input) {
    var key = input.getAttribute('data-setting');
    var error = document.getElementById('err-' + key);
    var range = L.SETTING_RANGES[key];

    function check(commit) {
      var result = L.validateSetting(key, input.value);
      if (!result.ok) {
        error.textContent = result.error;
        error.hidden = false;
        input.classList.add('invalid');
        if (commit) addLog('Chyba: neplatná hodnota "' + input.value + '" (' + range.label + ')');
        return;
      }
      error.hidden = true;
      input.classList.remove('invalid');
      if (commit) {
        applyResult(
          L.setSetting(state, key, result.value),
          range.label + ': ' + result.value + ' ' + range.unit
        );
      }
    }
    input.addEventListener('input', function () { check(false); });
    input.addEventListener('change', function () { check(true); });
  });

  // Posuvníky všetkých nastavení (cieľová teplota a prahy automatiky)
  document.querySelectorAll('input[type="range"][data-setting]').forEach(function (slider) {
    var key = slider.getAttribute('data-setting');
    var range = L.SETTING_RANGES[key];
    slider.addEventListener('input', function () {
      var field = document.getElementById('in-' + key);
      document.getElementById('err-' + key).hidden = true;
      field.classList.remove('invalid');
      var result = L.setSetting(state, key, slider.value);
      if (result.ok) {
        state = result.state;
        field.value = state.settings[key];
        showMessage(range.label + ': ' + state.settings[key] + ' ' + range.unit, false);
        render();
      }
    });
  });

  el.refillBtn.addEventListener('click', function () {
    applyResult(L.refillWater(state), 'Zásobník vody doplnený na 100 %.');
  });

  // Simulácia výpadku
  el.offlineBtn.addEventListener('click', function () {
    var result = L.setOnline(state, !state.online);
    state = result.state;
    var text = state.online ? 'Spojenie so zariadením obnovené.' : 'Zariadenie je offline.';
    showMessage(text, !state.online);
    addLog(text);
    render();
  });

  // Import stavu z JSON
  el.jsonLoad.addEventListener('click', function () {
    var result = L.parseState(el.jsonInput.value);
    if (!result.ok) {
      el.jsonError.textContent = result.error;
      el.jsonError.hidden = false;
      el.jsonInput.classList.add('invalid');
      addLog('Chyba JSON: ' + result.error);
      return;
    }
    el.jsonError.hidden = true;
    el.jsonInput.classList.remove('invalid');
    state = result.state;
    history = [state.sensors.temperature];
    addLog('Stav načítaný z JSON.');
    showMessage('Stav načítaný z JSON.', false);
    render();
  });

  el.jsonCopy.addEventListener('click', function () {
    el.jsonInput.value = L.serializeState(state, true);
    el.jsonError.hidden = true;
    el.jsonInput.classList.remove('invalid');
  });

  // ---------- Štart ----------
  initTheme();
  render();
  addLog('Dashboard spustený (simulácia).');
  setInterval(function () {
    readDevice();
    render();
  }, TICK_MS);
})();
