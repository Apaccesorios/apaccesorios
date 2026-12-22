(() => {
  'use strict';
  // Midnights in Cartago (UTC−05:00). Do not carry last year's notice forward.
  const afterChristmas = Date.UTC(2026, 11, 26, 5);
  const afterNewYear = Date.UTC(2027, 0, 2, 5);
  window.apHolidayDeliveryMessage = (now = Date.now()) => {
    if (now >= afterNewYear) return '';
    const dates = now < afterChristmas ? 'el 25 de diciembre ni el 1 de enero' : 'el 1 de enero';
    return 'En Cartago no hacemos domicilios ' + dates + '. Si necesitas tu pedido para una fecha específica, confirma la entrega en Ayuda AP antes de pagar.';
  };
})();
