/* The phone app talks to the online server. A website always uses the server it was opened from. */
window.TRAILRISE = {
  api: window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
    ? 'https://trailrise.onrender.com'
    : '',
};
