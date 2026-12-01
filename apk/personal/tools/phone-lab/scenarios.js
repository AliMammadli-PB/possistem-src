'use strict';

const labels = {
  offline: 'Test bağlantısı kəsildi.',
  online: 'Test bağlantısı bərpa olundu.',
  'drop-accept': 'Kassa növbəti sifarişi qəbul edəcək. Telefon onun cavabını görməyəcək.',
  price: 'Limonad bahalaşdı. Əvvəldən səbətə əlavə etdiyiniz məhsulun qiymətini yoxlayın.',
  alerts: 'Nümunələr hazırdır. Sahibkar ekranında xəbərdarlıqları açın.',
};
const status = document.getElementById('scenario-status');
document.querySelectorAll('[data-scenario]').forEach(button => button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    const mode = button.dataset.scenario;
    const response = await fetch('/lab/scenario', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }),
    });
    status.textContent = response.ok ? labels[mode] : 'Ssenari hazırlanmadı.';
  } catch {
    status.textContent = 'Yerli test kassası cavab vermir.';
  } finally {
    button.disabled = false;
  }
}));
