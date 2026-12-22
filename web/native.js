/*
 * native.js: the phone features of Trailrise (daily reminder, home screen
 * widgets, Android back button). On a normal website every call does nothing
 * and reports that reminders are not supported.
 *
 * Contract: see docs/architecture.md, section "window.native".
 */
(function () {
  'use strict';

  var REMINDER_ID = 2100;
  var CHANNEL_ID = 'trailrise-reminder';
  var STORE_KEY = 'trailrise.reminder';
  var DEFAULT_TIME = '21:00';
  var WEB_REASON = 'Reminders work in the phone app.';

  var cap = window.Capacitor;
  var isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  var plugins = (cap && cap.Plugins) || {};

  function platform() {
    if (!isNative || !cap.getPlatform) return 'web';
    var p = cap.getPlatform();
    return p === 'android' || p === 'ios' ? p : 'web';
  }

  function plugin(name) {
    return isNative ? plugins[name] || null : null;
  }

  /* ---------- reminder state (kept on the phone, mirrors the OS schedule) ---------- */

  function readStore() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return { on: false, time: DEFAULT_TIME };
      var s = JSON.parse(raw);
      return { on: !!s.on, time: validTime(s.time) ? s.time : DEFAULT_TIME };
    } catch (e) {
      return { on: false, time: DEFAULT_TIME };
    }
  }

  function writeStore(s) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(s));
    } catch (e) { /* private mode: the OS schedule still works */ }
  }

  function validTime(t) {
    if (typeof t !== 'string') return false;
    var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
    return !!m;
  }

  function hm(time) {
    var parts = time.split(':');
    return { hour: parseInt(parts[0], 10), minute: parseInt(parts[1], 10) };
  }

  /* ---------- reminder ---------- */

  function reminderGet() {
    var s = readStore();
    return Promise.resolve({ on: s.on, time: s.time, supported: isNative });
  }

  function cancelReminder(LN) {
    if (!LN) return Promise.resolve();
    return LN.cancel({ notifications: [{ id: REMINDER_ID }] }).catch(function () {});
  }

  function ensureChannel(LN) {
    if (platform() !== 'android') return Promise.resolve();
    return LN.createChannel({
      id: CHANNEL_ID,
      name: 'Daily planning reminder',
      description: 'The evening reminder to plan tomorrow',
      importance: 4,
      visibility: 1,
      vibration: true
    }).catch(function () {});
  }

  function askPermission(LN) {
    return LN.checkPermissions().then(function (res) {
      if (res && res.display === 'granted') return true;
      return LN.requestPermissions().then(function (r) {
        return !!(r && r.display === 'granted');
      });
    });
  }

  function reminderSet(opts) {
    opts = opts || {};
    var time = validTime(opts.time) ? opts.time : DEFAULT_TIME;
    var on = !!opts.on;
    var LN = plugin('LocalNotifications');

    if (!LN) {
      writeStore({ on: false, time: time });
      return Promise.resolve({ on: false, time: time, supported: false, reason: WEB_REASON });
    }

    if (!on) {
      writeStore({ on: false, time: time });
      return cancelReminder(LN).then(function () {
        return { on: false, time: time, supported: true };
      });
    }

    return askPermission(LN).then(function (granted) {
      if (!granted) {
        writeStore({ on: false, time: time });
        return {
          on: false,
          time: time,
          supported: true,
          reason: 'Notifications are off for Trailrise. Allow them in phone settings to get the reminder.'
        };
      }
      return ensureChannel(LN).then(function () {
        // Same id every time: cancel first, so a reschedule never duplicates.
        return cancelReminder(LN);
      }).then(function () {
        var t = hm(time);
        return LN.schedule({
          notifications: [{
            id: REMINDER_ID,
            channelId: CHANNEL_ID,
            title: 'Plan tomorrow',
            body: 'Pick one to three things for tomorrow. It takes two minutes.',
            smallIcon: 'ic_stat_trailrise',
            iconColor: '#c8371b',
            extra: { route: '#tomorrow' },
            // Inexact on purpose: the plugin would otherwise ask for the exact-alarm permission.
            isExactNotification: false,
            schedule: {
              on: { hour: t.hour, minute: t.minute },
              repeats: true,
              // Also fire when the phone is asleep. Android may still delay it a little.
              allowWhileIdle: true
            }
          }]
        });
      }).then(function () {
        writeStore({ on: true, time: time });
        return { on: true, time: time, supported: true };
      }).catch(function () {
        writeStore({ on: false, time: time });
        return {
          on: false,
          time: time,
          supported: true,
          reason: 'The reminder could not be turned on. Please try again.'
        };
      });
    });
  }

  /* Tapping the reminder opens the app on #tomorrow. */
  function routeFromTap(route) {
    if (!route) return;
    if (typeof route !== 'string' || route.charAt(0) !== '#') return;
    window.location.hash = route;
  }

  function wireNotificationTaps() {
    var LN = plugin('LocalNotifications');
    if (!LN || !LN.addListener) return;
    LN.addListener('localNotificationActionPerformed', function (evt) {
      var extra = evt && evt.notification && evt.notification.extra;
      routeFromTap(extra && extra.route);
    });
  }

  /* ---------- widgets ---------- */

  function widget(data) {
    var W = plugin('TrailriseWidget');
    if (!W) return Promise.resolve();
    var json;
    try {
      json = JSON.stringify(data || {});
    } catch (e) {
      return Promise.resolve();
    }
    return W.update({ data: json }).catch(function () {});
  }

  /* ---------- Android back button ---------- */

  function wireBackButton() {
    var App = plugin('App');
    if (!App || !App.addListener) return;
    App.addListener('backButton', function (info) {
      var ev = new CustomEvent('trailrise:back', { cancelable: true });
      var notPrevented = window.dispatchEvent(ev);
      if (!notPrevented) return; // a dialog or screen handled it
      if (info && info.canGoBack) {
        window.history.back();
      } else if (App.exitApp) {
        App.exitApp();
      }
    });
  }

  /* ---------- setup ---------- */

  if (isNative) {
    wireBackButton();
    wireNotificationTaps();
  }

  window.native = {
    platform: platform(),
    reminder: {
      get: reminderGet,
      set: reminderSet
    },
    widget: widget
  };
})();
