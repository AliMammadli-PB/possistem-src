import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';

// Superadmin sets the customer's panel password. Open web sessions are closed; tills keep working.
export function CustomerPassword({ customerId, email }: { customerId: string; email?: string | null }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mustChange, setMustChange] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const mismatch = confirm.length > 0 && password !== confirm;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || password.length < 12 || password !== confirm) return;
    setBusy(true);
    setMessage('');
    try {
      await api(`/customers/${customerId}/password`, { method: 'PUT', body: JSON.stringify({ password, mustChange }) });
      setPassword('');
      setConfirm('');
      setMessage(mustChange ? 'Şifrə dəyişdi. Müştəri növbəti girişdə öz şifrəsini təyin edəcək.' : 'Şifrə dəyişdi. Açıq veb sessiyalar bağlandı.');
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'Şifrə dəyişmədi. Yenidən yoxlayın.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="card">
    <h2>Müştərinin panel şifrəsi</h2>
    {email && <p>{email}</p>}
    <form onSubmit={submit} autoComplete="off">
      <label>Yeni şifrə<input type="password" value={password} onChange={event => setPassword(event.target.value)}
        minLength={12} maxLength={128} required autoComplete="new-password" /></label>
      <label>Yeni şifrə (təkrar)<input type="password" value={confirm} onChange={event => setConfirm(event.target.value)}
        minLength={12} maxLength={128} required autoComplete="new-password" /></label>
      {mismatch && <p role="alert">Şifrələr eyni deyil.</p>}
      <label><input type="checkbox" checked={mustChange} onChange={event => setMustChange(event.target.checked)} /> Növbəti girişdə müştəri şifrəni özü dəyişsin</label>
      <p className="muted">Ən azı 12 simvol. Kassalar işləməyə davam edir; yalnız possistem.az paneldə açıq sessiyalar bağlanır.</p>
      <button className="btn primary" type="submit" disabled={busy || password.length < 12 || password !== confirm}>Şifrəni dəyiş</button>
    </form>
    {message && <p role="status">{message}</p>}
  </section>;
}
