import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';

export function CustomerAssistantAccess({ customerId, email }: { customerId: string; email?: string | null }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const url = `/customers/${customerId}/assistant-access`;
  useEffect(() => {
    let current = true;
    void api<{ enabled: boolean }>(url).then(result => {
      if (current) setEnabled(result.enabled);
    }).catch(() => {
      if (current) setMessage('Köməkçi icazəsinin vəziyyəti alınmadı.');
    });
    return () => { current = false; };
  }, [url]);

  async function save(value: string | null) {
    if (busy) return;
    setCode('');
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ enabled: boolean }>(url, { method: 'PUT', body: JSON.stringify({ code: value }) });
      setEnabled(result.enabled);
      setMessage(result.enabled ? 'Yeni kod saxlanıldı. Əvvəlki icazələr bağlandı.' : 'Xüsusi giriş söndürüldü.');
    } catch {
      setMessage('Ayar saxlanmadı. Yenidən yoxlayın.');
    } finally {
      setBusy(false);
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length >= 12) void save(code);
  };
  return <section className="card">
    <h2>Köməkçi və hesabat üçün xüsusi giriş</h2>
    {email && <p>{email}</p>}
    <p>Vəziyyət · {enabled === null ? 'Yoxlanılır' : enabled ? 'Aktiv' : 'Bağlı'}</p>
    <form onSubmit={submit} autoComplete="off">
      <label>Yeni xüsusi kod<input type="password" value={code} onChange={event => setCode(event.target.value)}
        minLength={12} maxLength={128} required autoComplete="new-password" /></label>
      <p className="muted">Ən azı 12 simvol. Aktivləşdirilən icazə 15 dəqiqə davam edir.</p>
      <button className="btn primary" type="submit" disabled={busy || enabled === null || code.length < 12}>Kodu saxla</button>
      {enabled && <button className="btn" type="button" disabled={busy} onClick={() => void save(null)}>Xüsusi girişi söndür</button>}
    </form>
    {message && <p role="status">{message}</p>}
  </section>;
}
